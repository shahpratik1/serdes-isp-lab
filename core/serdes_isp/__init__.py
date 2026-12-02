"""Deterministic diagnostic engine for automotive camera SerDes, V4L2 traces, and ISP IQ."""

from .iq_evaluator import evaluate_iq
from .serdes_validator import validate_serdes
from .trace_analyzer import analyze_trace
from .matrix import (
    DESERIALIZERS,
    IMAGERS,
    ISP_PROFILES,
    SERDES_PAIRS,
    SERIALIZERS,
    SOC_RECEIVERS,
    attribute_report_components,
    build_component_coverage_matrix,
    evaluate_variant_matrix,
    render_variant_matrix_markdown,
    simulate_component_swap,
)
from .triage import analyze_all_bundles, analyze_bundle, render_batch_markdown, render_markdown_brief

__all__ = [
    "DESERIALIZERS",
    "IMAGERS",
    "ISP_PROFILES",
    "SERDES_PAIRS",
    "SERIALIZERS",
    "SOC_RECEIVERS",
    "analyze_all_bundles",
    "analyze_bundle",
    "analyze_trace",
    "attribute_report_components",
    "build_component_coverage_matrix",
    "evaluate_iq",
    "evaluate_variant_matrix",
    "render_batch_markdown",
    "render_markdown_brief",
    "render_variant_matrix_markdown",
    "simulate_component_swap",
    "validate_serdes",
]

__version__ = "1.0.0"
