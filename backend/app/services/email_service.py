from email.message import EmailMessage
import logging
import smtplib
import urllib.parse

import httpx

from app.config import settings

logger = logging.getLogger(__name__)


def _resolve_provider() -> str:
    configured = (settings.email_provider or "auto").strip().lower()
    if configured in ("resend", "smtp", "console"):
        return configured
    if settings.resend_api_key:
        return "resend"
    if settings.smtp_host:
        return "smtp"
    return "console"


def _send_via_resend(to_email: str, subject: str, text_body: str, html_body: str) -> bool:
    if not settings.resend_api_key:
        logger.warning("RESEND_API_KEY is not configured; cannot send email via Resend.")
        return False
    resp = httpx.post(
        "https://api.resend.com/emails",
        headers={
            "Authorization": f"Bearer {settings.resend_api_key}",
            "Content-Type": "application/json",
        },
        json={
            "from": settings.email_from,
            "to": [to_email],
            "subject": subject,
            "text": text_body,
            "html": html_body,
        },
        timeout=10.0,
    )
    if resp.status_code >= 400:
        logger.error("Resend email failed (%s): %s", resp.status_code, resp.text)
        return False
    return True


def _send_via_smtp(to_email: str, subject: str, text_body: str, html_body: str) -> bool:
    if not settings.smtp_host:
        logger.warning("SMTP_HOST is not configured; cannot send email via SMTP.")
        return False
    msg = EmailMessage()
    msg["From"] = settings.email_from
    msg["To"] = to_email
    msg["Subject"] = subject
    msg.set_content(text_body)
    msg.add_alternative(html_body, subtype="html")

    with smtplib.SMTP(settings.smtp_host, settings.smtp_port, timeout=10) as server:
        if settings.smtp_use_tls:
            server.starttls()
        if settings.smtp_user and settings.smtp_password:
            server.login(settings.smtp_user, settings.smtp_password)
        server.send_message(msg)
    return True


def send_password_reset_email(to_email: str, raw_token: str) -> dict:
    base_url = (settings.frontend_url or "http://localhost:3000").rstrip("/")
    reset_url = f"{base_url}/login?mode=forgot&token={urllib.parse.quote(raw_token)}"
    subject = "Reset your Ughrani password"

    text_body = (
        "Namaste,\n\n"
        "We received a request to reset your Ughrani password.\n\n"
        f"Click this link to choose a new password (valid for 1 hour):\n{reset_url}\n\n"
        f"Or paste this reset token on the Forgot Password screen:\n{raw_token}\n\n"
        "If you did not request this, you can safely ignore this email.\n\n"
        "— Ughrani"
    )
    html_body = f"""
    <div style="font-family: system-ui, -apple-system, sans-serif; color: #2A211B; line-height: 1.5; max-width: 520px;">
      <p style="font-size: 13px; letter-spacing: 0.14em; text-transform: uppercase; color: #C07A58; margin: 0 0 8px;">Ughrani</p>
      <h2 style="margin: 0 0 12px; font-weight: 500;">Reset your password</h2>
      <p>We received a request to reset your Ughrani account password. This link expires in <strong>1 hour</strong>.</p>
      <p style="margin: 22px 0;">
        <a href="{reset_url}" style="display: inline-block; background: #C07A58; color: #15120F; text-decoration: none; padding: 12px 22px; border-radius: 999px; font-weight: 600;">
          Reset Password →
        </a>
      </p>
      <p style="font-size: 13px; color: #6D6A63;">Or paste this one-time token manually:</p>
      <p style="font-family: monospace; background: #F4EDE4; padding: 10px 12px; border-radius: 8px; word-break: break-all;">{raw_token}</p>
      <p style="font-size: 12px; color: #8E8277; margin-top: 20px;">If you did not request a password reset, you can safely ignore this email.</p>
    </div>
    """

    provider = _resolve_provider()
    try:
        if provider == "resend":
            sent = _send_via_resend(to_email, subject, text_body, html_body)
            return {"sent": sent, "provider": "resend"}
        if provider == "smtp":
            sent = _send_via_smtp(to_email, subject, text_body, html_body)
            return {"sent": sent, "provider": "smtp"}
        logger.info("[console email] Password reset for %s -> %s", to_email, reset_url)
        return {"sent": False, "provider": "console"}
    except Exception:
        logger.exception("Failed to send password reset email via %s", provider)
        return {"sent": False, "provider": provider}
