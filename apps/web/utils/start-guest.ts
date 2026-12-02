export async function startGuestSession(): Promise<string | null> {
  const res = await fetch("/api/guest/start", { method: "POST" });
  if (res.ok) {
    window.location.href = "/dashboard";
    return null;
  }
  const body = (await res.json().catch(() => ({}))) as { error?: string };
  return body.error ?? `Could not start guest mode (${res.status})`;
}
