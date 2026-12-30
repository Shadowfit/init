"""quota_report.py 시험 — AWS 없이.   python scripts/aws/test_quota_report.py"""
import unittest

import quota_report as q


def fake(answers):
    """(서비스, 동작) → 값 또는 예외. 한도는 한도 코드로 가른다."""
    def run(*args):
        key = args[args.index("--quota-code") + 1] if "--quota-code" in args else args[1]
        answer = answers[key]
        if isinstance(answer, Exception):
            raise answer
        return answer
    return run


USAGE = {
    # 측정용 큰 서버가 함께 있어도 추가 서버는 운영 서버 크기로 센다
    "describe-instances": [["t3.large", "i-prod", "shadowfit-prod", None], ["c7i.2xlarge", "i-m", "measure", None],
                           # 한도가 따로라 vCPU 합계에 안 들어간다
                           ["g4dn.xlarge", "i-g", "gpu", None], ["c7i.2xlarge", "i-s", "spot", "spot"]],
    "describe-instance-types": [["t3.large", 2], ["c7i.2xlarge", 8]],
    "describe-addresses": ["x"],
    "describe-volumes": [[30, "i-prod"], [20, "i-prod"], [20, "i-m"]],
    "describe-snapshots": ["a", "b"],
}


def limits(vcpu=32, eip=5, gp3=50, snap=1000):
    return {q.VCPU[1]: {"Quota": {"Value": vcpu}}, q.EIP[1]: {"Quota": {"Value": eip}},
            q.GP3_TIB[1]: {"Quota": {"Value": gp3}}, q.SNAPSHOTS[1]: {"Quota": {"Value": snap}}}


class QuotaReport(unittest.TestCase):
    def test_peak_counts_two_more_servers(self):
        rows = q.report(fake({**USAGE, **limits()}))
        self.assertEqual([r[1] for r in rows], [14, 2, 170 / 1024, 9])
        self.assertEqual(q.exit_code(rows), 0)

    def test_short_limit_fails(self):
        rows = q.report(fake({**USAGE, **limits(vcpu=13)}))
        self.assertEqual(rows[0][3], "모자람")
        self.assertEqual(q.exit_code(rows), 1)

    def test_denied_is_unknown_not_enough(self):
        rows = q.report(fake({**USAGE, **limits(), q.VCPU[1]: q.Unknown("권한 없음")}))
        self.assertEqual((rows[0][3], rows[0][4]), ("모름", "권한 없음"))
        self.assertEqual(q.exit_code(rows), 2)

    def test_eip_falls_back_to_account_attribute(self):
        answers = {**USAGE, **limits(), q.EIP[1]: q.Unknown("권한 없음"),
                   "describe-account-attributes": "5"}
        self.assertEqual(q.report(fake(answers))[1][2:4], (5.0, "충분"))


if __name__ == "__main__":
    unittest.main()
