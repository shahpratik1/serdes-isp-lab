import type {
  AiSummaryResponsePayload,
  FullAnalysisReport,
  PlainEnglishDiagnosis,
} from '../../../shared/diagnostics';

const WORKERS_AI_MODEL = '@cf/google/gemma-4-26b-a4b-it';

function extractWorkersAiText(aiRes: unknown): string {
  if (typeof aiRes === 'string') return aiRes.trim();
  if (aiRes && typeof aiRes === 'object') {
    const obj = aiRes as {
      response?: unknown;
      choices?: { message?: { content?: unknown }; text?: unknown }[];
    };
    if (typeof obj.response === 'string' && obj.response.trim()) {
      return obj.response.trim();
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
  return [
    'You are an automotive camera diagnostics assistant (GMSL2/3, FPD-Link III/IV, ASA-ML, MIPI CSI-2, Linux V4L2, Automotive ISP).',
    'STRICT RULE: Never invent numbers, register addresses, or metrics. Only cite facts present in the verified JSON and report below.',
    params.userPrompt ? `Focus request: ${params.userPrompt}` : '',
    `Plain-English diagnosis: ${params.plainEnglish.headline} (${params.plainEnglish.whereItFailed}). ${params.plainEnglish.whatHappened}`,
    `Deterministic Markdown Brief:\n${params.deterministicMarkdown}`,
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
    const model = params.byok.model.trim() || 'meta/llama-3.3-70b-instruct';
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 10_000);
      const response = await fetch(params.byok.endpointUrl.trim(), {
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
      clearTimeout(timeout);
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
