from datetime import date
import re


_FY_RE = re.compile(r"^(\d{4})-(\d{2})$")


def current_fy(today: date) -> str:
    start_year = today.year if today.month >= 4 else today.year - 1
    end_short = str(start_year + 1)[-2:]
    return f"{start_year}-{end_short}"


def available_fys(today: date, count: int = 3) -> list[str]:
    start_year = today.year if today.month >= 4 else today.year - 1
    return [f"{start_year - i}-{str(start_year - i + 1)[-2:]}" for i in range(count)]


def parse_fy_bounds(fy: str | None) -> tuple[date, date] | None:
    if not fy:
        return None
    val = fy.strip()
    if not val or val.lower() == "all":
        return None
    match = _FY_RE.match(val)
    if not match:
        return None
    start_year = int(match.group(1))
    end_short = int(match.group(2))
    if (start_year + 1) % 100 != end_short:
        return None
    return date(start_year, 4, 1), date(start_year + 1, 3, 31)
