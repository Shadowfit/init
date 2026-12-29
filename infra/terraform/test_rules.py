"""`terraform test` 가 못 보는 규칙을 .tf 파일을 읽어 확인한다 (#1518). 규칙 번호는 tests/rules.tftest.hcl 과 같다.

terraform test 는 lifecycle(prevent_destroy)을 읽지 못하고, 이름을 아는 자원만 본다 —
새로 추가한 포트·버킷·권한 연결은 여기서 «전부 훑어» 잡는다.

    python infra/terraform/test_rules.py -v
"""

import pathlib
import re
import unittest

ROOT = pathlib.Path(__file__).resolve().parent


def read_tf():
    """모든 .tf 를 주석을 뺀 한 덩어리로. 줄 첫머리의 # 과 // 만 뺀다(문자열 속 # 을 안 건드리게)."""
    text = "\n".join(p.read_text(encoding="utf-8") for p in sorted(ROOT.glob("*.tf")))
    return re.sub(r"(?m)^\s*(#|//).*$", "", text)


def resources(text, kind):
    """{이름: 본문}. terraform fmt 를 거친 파일이라 닫는 중괄호가 줄 첫머리에 온다."""
    pattern = r'(?ms)^resource "%s" "(\w+)" \{\n(.*?)^\}' % re.escape(kind)
    return dict(re.findall(pattern, text))


def value(body, key):
    found = re.search(r"(?m)^\s*%s\s*=\s*(.+?)\s*(?:#.*)?$" % key, body)
    return found.group(1) if found else None


class Rules(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tf = read_tf()

    def test_1_data_volume_cannot_be_destroyed(self):
        body = resources(self.tf, "aws_ebs_volume")["data"]
        self.assertEqual("true", value(body, "prevent_destroy"), "[규칙 1] 데이터 디스크의 삭제 방지가 없다.")

    def test_3_only_80_and_443_are_open(self):
        rules = resources(self.tf, "aws_vpc_security_group_ingress_rule")
        self.assertTrue(rules, "[규칙 3] 들어오는 규칙을 하나도 못 찾았다.")
        for name, body in rules.items():
            ports = (value(body, "from_port"), value(body, "to_port"))
            self.assertIn(ports, [("80", "80"), ("443", "443")], f"[규칙 3] {name} 이 80·443 말고 다른 포트를 연다.")
        # 위 자원 말고 다른 방식으로 여는 길
        self.assertNotIn('"aws_security_group_rule"', self.tf, "[규칙 3] 다른 종류의 보안 그룹 규칙이 있다.")
        for name, body in resources(self.tf, "aws_security_group").items():
            self.assertNotRegex(body, r"(?m)^\s*(dynamic\s+\"ingress\"|ingress\b)", f"[규칙 3] {name} 안에 ingress 가 있다.")

    def test_5_every_bucket_blocks_public_access(self):
        buckets = set(resources(self.tf, "aws_s3_bucket"))
        self.assertTrue(buckets, "[규칙 5] 버킷을 하나도 못 찾았다.")
        blocked = set()
        flags = ["block_public_acls", "block_public_policy", "ignore_public_acls", "restrict_public_buckets"]
        for body in resources(self.tf, "aws_s3_bucket_public_access_block").values():
            target = re.fullmatch(r"aws_s3_bucket\.(\w+)\.id", value(body, "bucket") or "")
            if target and all(value(body, flag) == "true" for flag in flags):
                blocked.add(target.group(1))
        self.assertEqual(set(), buckets - blocked, "[규칙 5] 공개 차단이 빠진 버킷이 있다.")

    def test_8_no_extra_policy_on_host_role(self):
        attached = [
            value(body, "policy_arn")
            for body in resources(self.tf, "aws_iam_role_policy_attachment").values()
            if value(body, "role") == "aws_iam_role.host.name"
        ]
        self.assertEqual(
            ['"arn:aws:iam::aws:policy/AmazonSSMManagedInstanceCore"'], attached, "[규칙 8] 서버 역할에 다른 정책이 붙었다."
        )
        inline = [
            name
            for name, body in resources(self.tf, "aws_iam_role_policy").items()
            if value(body, "role") == "aws_iam_role.host.id"
        ]
        self.assertEqual(["host"], inline, "[규칙 8] 서버 역할에 다른 인라인 정책이 붙었다.")

    def test_9_github_roles_share_the_main_only_trust(self):
        self.assertEqual(
            1, self.tf.count("sts:AssumeRoleWithWebIdentity"), "[규칙 9] GitHub 신뢰 정책이 하나가 아니다."
        )


if __name__ == "__main__":
    unittest.main()
