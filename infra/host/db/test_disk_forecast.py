"""disk_forecast.py 시험.   python infra/host/db/test_disk_forecast.py"""
import unittest

import disk_forecast as d


class Forecast(unittest.TestCase):
    def test_scales_with_members(self):
        one, ten = d.forecast(100, 3, 600, 50, 1), d.forecast(1000, 3, 600, 50, 1)
        self.assertAlmostEqual(ten["pose"], one["pose"] * 10)
        self.assertAlmostEqual(one["rows_per_day"], 100 * 3 / 7 * 600 * 3)

    def test_too_small_disk_says_so(self):
        f = d.forecast(10000, 7, 600, 50, 1)
        self.assertIsNone(f["days_after_steady"])
        self.assertIn("모자란다", d.render(f, 50))

    def test_no_members(self):
        self.assertNotIn("→", d.render(d.forecast(0, 3, 600, 50, 1), 50))


if __name__ == "__main__":
    unittest.main()
