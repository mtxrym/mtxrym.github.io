import importlib
import os
import tempfile
import unittest
from pathlib import Path

import yaml

from src.policy import UpdatePolicy, load_policy, parse_policy

ROOT = Path(__file__).resolve().parents[1]


class PolicyTest(unittest.TestCase):
    def test_repo_policy_loads(self):
        policy = load_policy()
        self.assertAlmostEqual(sum(policy.weights.values()), 1.0, places=3)
        self.assertGreaterEqual(policy.retention_days, policy.window_days)
        self.assertEqual(policy.per_source_limit, 800)
        self.assertEqual(policy.retention_days, 14)
        self.assertTrue(policy.llm.enabled)

    def test_policy_defaults_match_repo_config(self):
        defaults = UpdatePolicy()
        self.assertEqual(defaults.retention_days, 14)
        self.assertEqual(defaults.per_source_limit, 800)

    def test_workflow_cron_matches_policy(self):
        """抓取频率只能写在 workflow 里，这里保证它和 update_policy.yaml 中的说明一致。"""
        workflow = yaml.safe_load((ROOT / ".github" / "workflows" / "update-content.yml").read_text(encoding="utf-8"))
        triggers = workflow.get("on") or workflow.get(True)  # PyYAML 会把裸 on 解析成 True
        crons = [entry["cron"] for entry in triggers["schedule"]]
        self.assertEqual(crons, [load_policy().schedule_cron])

    def test_invalid_policy_rejected(self):
        with self.assertRaises(ValueError):
            parse_policy({"scoring": {"weights": {"hype": 1}}})
        with self.assertRaises(ValueError):
            parse_policy({"selection": {"window_days": 10}, "archive": {"retention_days": 5}})
        with self.assertRaises(ValueError):
            parse_policy({"selection": {"max_items": 0}})

    def test_legacy_modules_do_not_create_logs_on_import(self):
        with tempfile.TemporaryDirectory() as tmp:
            old_cwd = os.getcwd()
            try:
                os.chdir(tmp)
                import src.notifier as notifier
                import src.reporting as reporting

                importlib.reload(notifier)
                importlib.reload(reporting)
                self.assertFalse((Path(tmp) / "logs").exists())
            finally:
                os.chdir(old_cwd)


if __name__ == "__main__":
    unittest.main()
