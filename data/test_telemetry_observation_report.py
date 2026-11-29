"""Tests for the aggregate-only D1 workflow observation report."""
from __future__ import annotations

import json
import tempfile
import unittest
from pathlib import Path

from data.telemetry_observation_report import (
    main,
)


class TelemetryObservationReportTests(unittest.TestCase):
    def test_main_appends_only_aggregate_summary(self) -> None:
        with tempfile.TemporaryDirectory() as directory_name:
            directory = Path(directory_name)
            info_path = directory / "info.json"
            retention_path = directory / "retention.json"
            summary_path = directory / "summary.md"
            info_path.write_text(
                json.dumps({"database_size": 2048}),
                encoding="utf-8",
            )
            retention_path.write_text(
                json.dumps(
                    [
                        {
                            "results": [
                                {"older_than_14_days_count": 7}
                            ]
                        }
                    ]
                ),
                encoding="utf-8",
            )

            exit_code = main(
                [
                    str(info_path),
                    str(retention_path),
                    str(summary_path),
                ]
            )

            self.assertEqual(exit_code, 0)
            self.assertEqual(
                summary_path.read_text(encoding="utf-8"),
                (
                    "### Telemetry D1 observation report\n\n"
                    "- Database size: 2,048 bytes\n"
                    "- Rows older than 14 days: 7\n"
                ),
            )


if __name__ == "__main__":
    unittest.main()
