"""Bounded retries for transient errors from public observation pages."""

import random
import time
from urllib.error import HTTPError, URLError
from urllib.request import urlopen


def read_public(request, *, limit=5000000):
    for attempt in range(3):
        try:
            with urlopen(request, timeout=12) as response:
                content = response.read(limit + 1)
            if len(content) > limit:
                raise ValueError("Public response exceeds the size limit")
            return content
        except HTTPError as exc:
            if exc.code not in (408, 429, 500, 502, 503, 504) or attempt == 2:
                raise
            retry_after = exc.headers.get("Retry-After", "") if exc.headers else ""
            if retry_after and (not retry_after.isdigit() or int(retry_after) > 8):
                raise
            delay = max(2 ** (attempt + 1), int(retry_after or 0))
        except (URLError, TimeoutError, ConnectionError):
            if attempt == 2:
                raise
            delay = 2 ** (attempt + 1)
        time.sleep(delay + random.uniform(0, 0.5))
