"""Guard an action with Relapse before an agent runs it. Standard library only."""

import json
import urllib.request

BASE_URL = "http://localhost:3000"


def guard(domain, subject, version, signature, proposed_action, session=None):
    """Return the guard verdict for one proposed action: allow, block, stale or escalate."""
    body = json.dumps({
        "domain": domain,
        "subject": subject,
        "context": {"version": version, "signature": signature},
        "proposedAction": proposed_action,
    }).encode()
    req = urllib.request.Request(f"{BASE_URL}/api/guard", data=body, headers={"content-type": "application/json"})
    if session:
        req.add_header("cookie", f"relapse_session={session}")
    with urllib.request.urlopen(req) as res:
        return json.load(res)


if __name__ == "__main__":
    verdict = guard("sre", "checkout-api", "v2", "db-pool-exhaustion", "raise_pool_size")
    print(verdict["verdict"], "-", verdict["reason"])
    if verdict["verdict"] == "block":
        print("try instead:", ", ".join(verdict["alternatives"]) or "escalate to a human")
