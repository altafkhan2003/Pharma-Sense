"""Gmail SMTP delivery for PharmaSense verification emails."""
from email.message import EmailMessage
from email.utils import formataddr
import smtplib
import ssl

from flask import current_app


def send_password_reset_otp(recipient: str, otp: str) -> None:
    """Send a password-reset OTP using the configured Gmail account."""
    username = (current_app.config.get("GMAIL_USERNAME") or "").strip()
    app_password = (current_app.config.get("GMAIL_APP_PASSWORD") or "").replace(" ", "")
    sender_name = current_app.config.get("GMAIL_SENDER_NAME", "PharmaSense")

    if not username or not app_password:
        raise RuntimeError(
            "Gmail SMTP is not configured. Set PHARMASENSE_GMAIL_USERNAME "
            "and PHARMASENSE_GMAIL_APP_PASSWORD in backend/.env."
        )

    message = EmailMessage()
    message["Subject"] = "Your PharmaSense password reset code"
    message["From"] = formataddr((sender_name, username))
    message["To"] = recipient
    message.set_content(
        f"Hello,\n\n"
        f"Your PharmaSense password reset OTP is: {otp}\n\n"
        "This code expires in 5 minutes and can be used only once.\n"
        "If you did not request a password reset, you can ignore this email.\n\n"
        "PharmaSense Team\n"
    )

    context = ssl.create_default_context()
    with smtplib.SMTP("smtp.gmail.com", 587, timeout=20) as server:
        server.ehlo()
        server.starttls(context=context)
        server.ehlo()
        server.login(username, app_password)
        server.send_message(message)
