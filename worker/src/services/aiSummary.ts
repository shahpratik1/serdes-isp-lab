import type {
  AiSummaryResponsePayload,
  FullAnalysisReport,
  PlainEnglishDiagnosis,
} from '../../../shared/diagnostics';

const WORKERS_AI_MODEL = '@cf/meta/llama-3.3-70b-instruct-fp8-fast';

function extractWorkersAiText(aiRes: unknown): string {
  if (typeof aiRes === 'string') return aiRes.trim();
  if (aiRes && typeof aiRes === 'object') {
    const obj = aiRes as {
      response?: unknown;
      result?: { response?: unknown };
      choices?: { message?: { content?: unknown }; text?: unknown }[];
    };
    if (typeof obj.response === 'string' && obj.response.trim()) {
      return obj.response.trim();
    }
    if (typeof obj.result?.response === 'string' && obj.result.response.trim()) {
      return obj.result.response.trim();
    }
    const first = obj.choices?.[0];
    if (typeof first?.message?.content === 'string' && first.message.content.trim()) {
      return first.message.content.trim();
    }
    if (typeof first?.text === 'string' && first.text.trim()) {
      return first.text.trim();
    }
  }
  return '';
}

function buildGroundedPrompt(params: {
  report: FullAnalysisReport;
  plainEnglish: PlainEnglishDiagnosis;
  deterministicMarkdown: string;
  userPrompt?: string;
}): string {
  const topFindings = [
    ...params.report.serdes_report.findings,
    ...params.report.trace_report.findings,
    ...params.report.iq_report.findings,
  ]
    .slice(0, 6)
    .map((f) => `- [${f.severity}] ${f.title}: ${f.message}`)
    .join('\n');

  return [
    'Summarize this automotive camera diagnostic report in plain, crisp engineering bullets.',
    'STRICT RULE: Never invent numbers, registers, or metrics. Only cite exact values below.',
    params.userPrompt ? `Focus request: ${params.userPrompt}` : '',
    `Scenario: ${params.report.scenario_id} | Overall: ${params.report.overall_status} (${params.report.severity}) | Primary domain: ${params.report.primary_domain}`,
    `Where failed: ${params.plainEnglish.whereItFailed}`,
    `Headline: ${params.plainEnglish.headline}`,
    `Trigger findings:\n${topFindings || 'None (all checks passed)'}`,
    `Next actions:\n${params.plainEnglish.nextSteps.map((s, i) => `${i + 1}. ${s}`).join('\n')}`,
  ]
    .filter(Boolean)
    .join('\n\n');
}

function buildDeterministicExecutiveSummary(
  plainEnglish: PlainEnglishDiagnosis,
  report: FullAnalysisReport
): string {
  return `${plainEnglish.statusLabel}: ${plainEnglish.headline} at ${plainEnglish.whereItFailed}. ${plainEnglish.whatHappened} Recommended owner: ${report.triage_synthesis.escalation_owner}.`;
}

function validateByokEndpointUrl(rawUrl: string): URL | null {
  try {
    const parsed = new URL(rawUrl.trim());
    if (parsed.protocol !== 'https:') return null;
    const host = parsed.hostname.toLowerCase();
    if (
      host === 'localhost' ||
      host.endsWith('.local') ||
      host.endsWith('.internal') ||
      /^127\.|^10\.|^192\.168\.|^169\.254\.|^0\.|^172\.(1[6-9]|2\d|3[0-1])\./.test(host) ||
      host === '::1' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd')
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}

export async function generateEdgeAiSummary(params: {
  envAi?: Ai;
  edgeColo: string;
  report: FullAnalysisReport;
  plainEnglish: PlainEnglishDiagnosis;
  deterministicMarkdown: string;
  userPrompt?: string;
  useWorkersAi?: boolean;
  byok?: {
    endpointUrl: string;
    apiKey: string;
    model: string;
  };
}): Promise<Omit<AiSummaryResponsePayload, 'serverTimingMs'>> {
  const executiveSummary = buildDeterministicExecutiveSummary(params.plainEnglish, params.report);

  // 1. Optional explicit BYOK OpenAI-compatible proxy request
  if (params.byok?.apiKey.trim() && params.byok?.endpointUrl.trim()) {
    const validatedUrl = validateByokEndpointUrl(params.byok.endpointUrl);
    if (!validatedUrl) {
      return {
        provider: 'deterministic-fallback',
        model: 'deterministic-v1',
        executiveSummary,
        markdown: params.deterministicMarkdown,
        notice: 'BYOK endpoint must be a public HTTPS URL — used verified deterministic brief instead.',
        edgeColo: params.edgeColo,
      };
    }

    const model = params.byok.model.trim() || 'meta/llama-3.3-70b-instruct';
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), 10_000);
    try {
      const response = await fetch(validatedUrl.toString(), {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${params.byok.apiKey.trim()}`,
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          max_tokens: 1000,
          messages: [
            {
              role: 'system',
              content:
                'Summarize verified automotive camera triage telemetry concisely without inventing any numbers.',
            },
            {
              role: 'user',
              content: buildGroundedPrompt(params),
            },
          ],
        }),
        signal: controller.signal,
      });
      if (response.ok) {
        const data = (await response.json()) as {
          choices?: { message?: { content?: string } }[];
        };
        const content = data.choices?.[0]?.message?.content?.trim();
        if (content) {
          return {
            provider: 'byok',
            model,
            executiveSummary,
            markdown: content,
            edgeColo: params.edgeColo,
          };
        }
      }
      return {
        provider: 'deterministic-fallback',
        model: 'deterministic-v1',
        executiveSummary,
        markdown: params.deterministicMarkdown,
        notice: `BYOK endpoint returned HTTP ${response.status} — used verified deterministic brief instead.`,
        edgeColo: params.edgeColo,
      };
    } catch (err) {
      return {
        provider: 'deterministic-fallback',
        model: 'deterministic-v1',
        executiveSummary,
        markdown: params.deterministicMarkdown,
        notice: `BYOK call failed (${err instanceof Error ? err.message : 'network error'}) — used verified deterministic brief instead.`,
        edgeColo: params.edgeColo,
      };
    } finally {
      clearTimeout(timeout);
    }
  }

  // 2. Optional Cloudflare Workers AI binding (only invoked when explicitly enabled)
  if (params.useWorkersAi && params.envAi) {
    try {
      // Preserve `this` receiver on env.AI (`Ai` class uses private fields in workerd)
      const aiBinding = params.envAi as unknown as {
        run: (
          model: string,
          inputs: unknown,
          options?: { rejectIfBusy?: boolean }
        ) => Promise<unknown>;
      };
      const aiRes = await aiBinding.run(
        WORKERS_AI_MODEL,
        {
          messages: [
            {
              role: 'system',
              content:
                'Summarize verified automotive camera diagnostics for engineering leads and suppliers. Cite only numbers provided.',
            },
            {
              role: 'user',
              content: buildGroundedPrompt(params),
            },
          ],
          max_tokens: 900,
          temperature: 0.1,
        },
        { rejectIfBusy: true }
      );

      const responseText = extractWorkersAiText(aiRes);

      if (responseText) {
        return {
          provider: 'workers-ai',
          model: WORKERS_AI_MODEL,
          executiveSummary,
          markdown: responseText,
          edgeColo: params.edgeColo,
        };
      }
      return {
        provider: 'deterministic-fallback',
        model: 'deterministic-v1',
        executiveSummary,
        markdown: params.deterministicMarkdown,
        notice: 'Workers AI returned an empty response — served deterministic brief cleanly.',
        edgeColo: params.edgeColo,
      };
    } catch (err) {
      return {
        provider: 'deterministic-fallback',
        model: 'deterministic-v1',
        executiveSummary,
        markdown: params.deterministicMarkdown,
        notice: `Workers AI unavailable in current environment (${err instanceof Error ? err.message : 'local/busy'}) — served deterministic brief cleanly.`,
        edgeColo: params.edgeColo,
      };
    }
  }

  // 3. Zero-key deterministic fallback
  return {
    provider: 'deterministic-fallback',
    model: 'deterministic-v1',
    executiveSummary,
    markdown: params.deterministicMarkdown,
    notice: 'Deterministic rule-based brief active (no AI tokens consumed).',
    edgeColo: params.edgeColo,
  };
}
