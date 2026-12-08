import unittest
from urllib.parse import parse_qs
from app import filtered_payload, load_rows, summary


class UsageDataTests(unittest.TestCase):
    def test_known_data_rough_edges_are_normalized(self):
        rows = load_rows()
        services = {row["service"] for row in rows}
        self.assertIn("payments-api", services)
        self.assertNotIn("Payments-API", services)
        self.assertEqual(sum(row["p95_ms"] is None for row in rows), 2)
        self.assertEqual(sum(row["cost_usd"] is None for row in rows), 1)

    def test_summary_uses_valid_latency_and_cost_values(self):
        result = summary([
            {"requests": 100, "errors": 4, "p95_ms": None, "cost_usd": None},
            {"requests": 100, "errors": 6, "p95_ms": 200, "cost_usd": 10},
        ])
        self.assertEqual(result["errorRate"], 5)
        self.assertEqual(result["avgP95"], 200)
        self.assertEqual(result["cost"], 10)

    def test_filters_reject_unknown_service_and_invalid_range(self):
        with self.assertRaisesRegex(ValueError, "Unknown service"):
            filtered_payload(parse_qs("service=made-up"))
        with self.assertRaisesRegex(ValueError, "Start date"):
            filtered_payload(parse_qs("from=2026-10-20&to=2026-10-10"))
        with self.assertRaisesRegex(ValueError, "Invalid from date"):
            filtered_payload(parse_qs("from=not-a-date"))

    def test_filtered_payload_keeps_global_service_choices(self):
        result = filtered_payload(parse_qs("service=payments-api&from=2026-10-01&to=2026-10-03"))
        self.assertEqual(len(result["rows"]), 3)
        self.assertEqual(len(result["services"]), 8)
        self.assertEqual(len(result["availableDates"]), 30)
        self.assertEqual(result["previousRange"], {"from": "2026-09-28", "to": "2026-09-30"})
        self.assertEqual(result["previousSummary"]["records"], 0)
        self.assertEqual(result["previousRows"], [])

    def test_previous_window_matches_selected_window_length(self):
        result = filtered_payload(parse_qs("from=2026-10-10&to=2026-10-12"))
        self.assertEqual(result["previousRange"], {"from": "2026-10-07", "to": "2026-10-09"})
        self.assertEqual(result["summary"]["records"], 25)
        self.assertEqual(result["previousSummary"]["records"], 24)


if __name__ == "__main__":
    unittest.main()
