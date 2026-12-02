"""Command-line interface for deterministic SerDes, V4L2 media trace, and ISP IQ diagnostics."""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path
from typing import Sequence

from .common import load_json
from .matrix import (
    build_component_coverage_matrix,
    evaluate_variant_matrix,
    render_variant_matrix_markdown,
)
from .triage import analyze_all_bundles, analyze_bundle, render_batch_markdown, render_markdown_brief


def build_parser() -> argparse.ArgumentParser:
    """Construct the CLI argument parser for `serdes-isp`."""
    parser = argparse.ArgumentParser(
        prog="serdes-isp",
        description="Deterministic diagnostic engine for automotive SerDes, Linux V4L2 traces, and ISP IQ.",
    )
    subparsers = parser.add_subparsers(dest="command", required=True)

    analyze_cmd = subparsers.add_parser(
        "analyze",
        help="Analyze a diagnostic bundle directory or explicit serdes/trace/isp JSON files.",
    )
    analyze_cmd.add_argument(
        "--bundle",
        type=Path,
        default=None,
        help="Directory containing serdes_config.json, linux_trace.json, and isp_params.json.",
    )
    analyze_cmd.add_argument("--serdes", type=Path, default=None, help="Path to serdes_config.json.")
    analyze_cmd.add_argument("--trace", type=Path, default=None, help="Path to linux_trace.json.")
    analyze_cmd.add_argument("--isp", type=Path, default=None, help="Path to isp_params.json.")
    analyze_cmd.add_argument(
        "--scenario-id",
        type=str,
        default=None,
        help="Optional scenario identifier override.",
    )
    analyze_cmd.add_argument(
        "--format",
        choices=("json", "markdown", "both"),
        default="json",
        help="Output format (json, markdown, or both).",
    )
    analyze_cmd.add_argument(
        "--output-dir",
        type=Path,
        default=None,
        help="Optional directory to write <scenario_id>_report.json and/or <scenario_id>_escalation_brief.md.",
    )
    analyze_cmd.add_argument(
        "--strict",
        action="store_true",
        help="Exit with code 1 when overall_status is FAIL.",
    )

    batch_cmd = subparsers.add_parser(
        "analyze-all",
        help="Analyze all scenario bundles inside a fixtures directory and emit a matrix report.",
    )
    batch_cmd.add_argument(
        "--fixtures-dir",
        type=Path,
        default=Path("fixtures"),
        help="Root directory containing scenario bundle subdirectories.",
    )
    batch_cmd.add_argument(
        "--format",
        choices=("json", "markdown", "both"),
        default="json",
        help="Output format (json, markdown, or both).",
    )
    batch_cmd.add_argument(
        "--output-dir",
        type=Path,
        default=None,
        help="Optional directory to write batch_matrix_report.json and/or batch_matrix_report.md.",
    )
    batch_cmd.add_argument(
        "--strict",
        action="store_true",
        help="Exit with code 1 when any scenario fails.",
    )
    batch_cmd.add_argument(
        "--view",
        choices=("scenarios", "components"),
        default="scenarios",
        help="Matrix view mode (scenarios summary or component-stage attribution).",
    )

    matrix_cmd = subparsers.add_parser(
        "matrix",
        help="Evaluate a scenario bundle across an Imager x SerDes hardware variant matrix.",
    )
    matrix_cmd.add_argument(
        "--bundle",
        type=Path,
        required=True,
        help="Directory containing serdes_config.json, linux_trace.json, and isp_params.json.",
    )
    matrix_cmd.add_argument(
        "--imagers",
        type=str,
        default=None,
        help="Comma-separated imager IDs (e.g. IMX728,AR0823AT,IMX623).",
    )
    matrix_cmd.add_argument(
        "--serdes-pairs",
        type=str,
        default=None,
        help="Comma-separated SerDes pair IDs (e.g. MAX96717_GMSL2,DS90UB953_FPD3,DS90UB971_FPD4).",
    )
    matrix_cmd.add_argument(
        "--format",
        choices=("json", "markdown", "both"),
        default="json",
        help="Output format (json, markdown, or both).",
    )
    return parser


def main(argv: Sequence[str] | None = None) -> int:
    """Entrypoint for `python3 -m serdes_isp.cli` and `serdes-isp` console script."""
    parser = build_parser()
    args = parser.parse_args(argv)

    if args.command == "analyze":
        if args.bundle is None and not (args.serdes and args.trace and args.isp):
            parser.error("Provide --bundle <dir> or all of --serdes, --trace, and --isp.")

        try:
            report = analyze_bundle(
                bundle_dir=args.bundle,
                serdes_path=args.serdes,
                trace_path=args.trace,
                isp_path=args.isp,
                scenario_id=args.scenario_id,
            )
        except (FileNotFoundError, ValueError, json.JSONDecodeError) as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 2

        json_text = json.dumps(report, indent=2)
        md_text = render_markdown_brief(report)
        scenario_id = report["scenario_id"]

        if args.output_dir is not None:
            args.output_dir.mkdir(parents=True, exist_ok=True)
            if args.format in ("json", "both"):
                (args.output_dir / f"{scenario_id}_report.json").write_text(
                    json_text + "\n", encoding="utf-8"
                )
            if args.format in ("markdown", "both"):
                (args.output_dir / f"{scenario_id}_escalation_brief.md").write_text(
                    md_text + "\n", encoding="utf-8"
                )

        if args.format == "json":
            print(json_text)
        elif args.format == "markdown":
            print(md_text)
        else:
            print(json_text)
            print("\n---\n")
            print(md_text)

        if args.strict and report["overall_status"] == "FAIL":
            return 1
        return 0

    if args.command == "analyze-all":
        try:
            batch = (
                build_component_coverage_matrix(args.fixtures_dir)
                if args.view == "components"
                else analyze_all_bundles(args.fixtures_dir)
            )
        except (FileNotFoundError, ValueError, json.JSONDecodeError) as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 2

        json_text = json.dumps(batch, indent=2)
        md_text = render_batch_markdown(analyze_all_bundles(args.fixtures_dir)) if args.view == "components" else render_batch_markdown(batch)

        if args.output_dir is not None:
            args.output_dir.mkdir(parents=True, exist_ok=True)
            if args.format in ("json", "both"):
                (args.output_dir / "batch_matrix_report.json").write_text(
                    json_text + "\n", encoding="utf-8"
                )
            if args.format in ("markdown", "both"):
                (args.output_dir / "batch_matrix_report.md").write_text(
                    md_text + "\n", encoding="utf-8"
                )

        if args.format == "json":
            print(json_text)
        elif args.format == "markdown":
            print(md_text)
        else:
            print(json_text)
            print("\n---\n")
            print(md_text)

        if args.strict and batch.get("overall_status") == "FAIL":
            return 1
        return 0

    if args.command == "matrix":
        try:
            bpath = args.bundle
            if not bpath.is_dir():
                raise FileNotFoundError(f"Bundle directory not found: {bpath}")
            s_cfg = load_json(bpath / "serdes_config.json")
            t_cfg = load_json(bpath / "linux_trace.json")
            i_cfg = load_json(bpath / "isp_params.json")
            img_ids = [x.strip() for x in args.imagers.split(",") if x.strip()] if args.imagers else None
            pair_ids = [x.strip() for x in args.serdes_pairs.split(",") if x.strip()] if args.serdes_pairs else None
            matrix = evaluate_variant_matrix(
                s_cfg,
                t_cfg,
                i_cfg,
                scenario_id=str(s_cfg.get("scenario_id") or bpath.name),
                imager_ids=img_ids,
                serdes_pair_ids=pair_ids,
            )
        except (FileNotFoundError, KeyError, ValueError, json.JSONDecodeError) as exc:
            print(f"Error: {exc}", file=sys.stderr)
            return 2

        json_text = json.dumps(matrix, indent=2)
        md_text = render_variant_matrix_markdown(matrix)
        if args.format == "json":
            print(json_text)
        elif args.format == "markdown":
            print(md_text)
        else:
            print(json_text)
            print("\n---\n")
            print(md_text)
        return 0

    return 1


if __name__ == "__main__":
    raise SystemExit(main())
