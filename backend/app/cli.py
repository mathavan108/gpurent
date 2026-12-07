"""Admin commands (run inside the backend container):

  python -m app.cli make-admin --email you@example.com
        Give an account (that has logged in once) access to the /admin page.
  python -m app.cli create-host --name host-1 --price 15 [--upi host@upi]
        Add an admin-owned, approved host with one GPU. Prints the agent key ONCE.
        (Other people add their machines themselves on the website: "Rent out your GPU".)
  python -m app.cli new-key --name host-1
        Replace a host's secret key (if it leaked).
  python -m app.cli list
        Hosts, GPUs and status.
  python -m app.cli payouts --until 2026-12-13
        How much each host is owed for bookings settled up to that date (not yet paid).
  python -m app.cli record-payout --name host-1 --until 2026-12-13 --ref UTR123456
        After you sent the money by UPI: record it and mark those bookings as paid out.
"""
import argparse
from datetime import date

from app import db, payouts
from app.auth import new_host_key


def rupees(paise: int) -> str:
    return f"₹{paise / 100:,.2f}"


def make_admin(a) -> None:
    with db.transaction() as cur:
        cur.execute("update users set is_admin = true where lower(email) = lower(%s)", (a.email,))
        if cur.rowcount == 0:
            raise SystemExit("No such user. Log in on the website once first, then run this again.")
    print(f"{a.email} is now an admin. Reload the website to see the Admin link.")


def create_host(a) -> None:
    secret, secret_hash = new_host_key()
    price = round(a.price * 100)
    with db.transaction() as cur:
        cur.execute("""insert into hosts (name, secret_key_hash, upi_id, approved, default_price_paise)
                       values (%s, %s, %s, true, %s) returning id""",
                    (a.name, secret_hash, a.upi, price))
        host_id = cur.fetchone()["id"]
        cur.execute("""insert into gpus (host_id, gpu_index, model, vram_gb, price_per_hour_paise)
                       values (%s, 0, %s, %s, %s)""", (host_id, a.model, a.vram, price))
    print(f"Host '{a.name}' created with 1 GPU at {rupees(price)}/hour.")
    print("Put this in the agent's .env file (shown only once):")
    print(f"HOST_SECRET_KEY={secret}")


def new_key(a) -> None:
    secret, secret_hash = new_host_key()
    with db.transaction() as cur:
        cur.execute("update hosts set secret_key_hash = %s where name = %s", (secret_hash, a.name))
        if cur.rowcount == 0:
            raise SystemExit("no such host")
    print(f"HOST_SECRET_KEY={secret}")


def list_hosts(a) -> None:
    with db.transaction() as cur:
        cur.execute("""select h.name, h.status, h.approved, h.accepting, h.mode, h.last_seen, g.model,
                              g.vram_gb, g.price_per_hour_paise
                       from hosts h left join gpus g on g.host_id = h.id order by h.name""")
        for r in cur.fetchall():
            flags = ("approved" if r["approved"] else "PENDING") + ("" if r["accepting"] else ",paused")
            price = rupees(r["price_per_hour_paise"]) if r["price_per_hour_paise"] else "-"
            print(f"{r['name']:<16} {r['status']:<8} {flags:<16} {r['mode'] or '-':<5} "
                  f"{r['model'] or '(no GPU yet)'} {r['vram_gb'] or ''}GB {price}/h last_seen={r['last_seen']}")


def show_owed(a) -> None:
    with db.transaction() as cur:
        rows = payouts.owed(cur, date.fromisoformat(a.until))
    if not rows:
        print("Nothing owed.")
    for r in rows:
        print(f"{r['name']:<16} UPI={r['upi_id'] or '(not set)':<24} bookings={r['bookings']:<4} "
              f"owed={rupees(r['owed_paise'])}")


def record_payout(a) -> None:
    with db.transaction() as cur:
        cur.execute("select id from hosts where name = %s", (a.name,))
        host = cur.fetchone()
        if host is None:
            raise SystemExit("no such host")
        payout = payouts.record(cur, host["id"], date.fromisoformat(a.until), a.ref)
    print(f"Recorded payout of {rupees(payout['amount_paise'])} to {a.name} (ref {a.ref}).")


def main() -> None:
    p = argparse.ArgumentParser(prog="python -m app.cli")
    sub = p.add_subparsers(dest="cmd", required=True)
    m = sub.add_parser("make-admin")
    m.add_argument("--email", required=True)
    m.set_defaults(fn=make_admin)
    c = sub.add_parser("create-host")
    c.add_argument("--name", required=True)
    c.add_argument("--price", type=float, required=True, help="rupees per hour, e.g. 15")
    c.add_argument("--model", default="RTX 3060")
    c.add_argument("--vram", type=int, default=6)
    c.add_argument("--upi", default=None)
    c.set_defaults(fn=create_host)
    k = sub.add_parser("new-key")
    k.add_argument("--name", required=True)
    k.set_defaults(fn=new_key)
    sub.add_parser("list").set_defaults(fn=list_hosts)
    o = sub.add_parser("payouts")
    o.add_argument("--until", default=date.today().isoformat())
    o.set_defaults(fn=show_owed)
    r = sub.add_parser("record-payout")
    r.add_argument("--name", required=True)
    r.add_argument("--until", required=True)
    r.add_argument("--ref", required=True, help="UPI transaction reference (UTR)")
    r.set_defaults(fn=record_payout)

    args = p.parse_args()
    db.pool.open(wait=True)
    try:
        args.fn(args)
    finally:
        db.pool.close()


if __name__ == "__main__":
    main()
