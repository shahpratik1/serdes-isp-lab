"""Shared zero-dependency utilities for serdes_isp diagnostic modules."""

from __future__ import annotations

import json
import math
from pathlib import Path
from typing import Any, Sequence


SEVERITY_ORDER = {"CRITICAL": 0, "WARNING": 1, "INFO": 2}


def round_num(value: float, digits: int = 2) -> float:
    """Round a float deterministically and normalize negative zero."""
    rounded = round(float(value), digits)
    return 0.0 if rounded == 0.0 else rounded


def percentile(values: Sequence[float], pct: float) -> float:
    """Compute a deterministic linear-interpolated percentile in [0, 100]."""
    if not values:
        return 0.0
    ordered = sorted(float(v) for v in values)
    if len(ordered) == 1:
        return ordered[0]
    rank = (len(ordered) - 1) * (pct / 100.0)
    low = math.floor(rank)
    high = math.ceil(rank)
    if low == high:
        return ordered[low]
    weight = rank - low
    return ordered[low] * (1.0 - weight) + ordered[high] * weight


def normalize_status(findings: Sequence[dict[str, Any]]) -> str:
    """Derive PASS/WARN/FAIL status from a list of finding dicts."""
    severities = {f.get("severity", "INFO") for f in findings}
    if "CRITICAL" in severities:
        return "FAIL"
    if "WARNING" in severities:
        return "WARN"
    return "PASS"


def make_finding(
    *,
    finding_id: str,
    domain: str,
    severity: str,
    rule: str,
    title: str,
    message: str,
    expected: Any,
    actual: Any,
    recommendation: str,
    owner: str,
) -> dict[str, Any]:
    """Create a normalized deterministic diagnostic finding object."""
    return {
        "id": finding_id,
        "domain": domain,
        "severity": severity,
        "rule": rule,
        "title": title,
        "message": message,
        "expected": expected,
        "actual": actual,
        "recommendation": recommendation,
        "owner": owner,
    }


def sort_findings(findings: list[dict[str, Any]]) -> list[dict[str, Any]]:
    """Sort findings deterministically by severity then finding ID."""
    return sorted(
        findings,
        key=lambda item: (SEVERITY_ORDER.get(item.get("severity", "INFO"), 99), item.get("id", "")),
    )


def load_json(path: str | Path) -> dict[str, Any]:
    """Load a UTF-8 JSON object from disk with explicit validation."""
    file_path = Path(path)
    if not file_path.is_file():
        raise FileNotFoundError(f"JSON input file not found: {file_path}")
    with file_path.open("r", encoding="utf-8") as handle:
        data = json.load(handle)
    if not isinstance(data, dict):
        raise ValueError(f"Expected JSON object in {file_path}, got {type(data).__name__}")
    return data
