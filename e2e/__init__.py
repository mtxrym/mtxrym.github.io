"""Opaque-box E2E verification suite for the /llm/ LLM Engineering Guide.

Lives outside `tests/` so CI (`python -m unittest discover -s tests -t .`)
never imports Playwright.
"""

from __future__ import annotations

__all__ = [
    "common",
    "run_e2e",
    "tier1_features",
    "tier2_boundaries",
    "tier3_interactions",
    "tier4_scenarios",
    "tier5_adversarial",
]
