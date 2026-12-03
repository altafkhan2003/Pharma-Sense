"""Gmail SMTP delivery for PharmaSense verification emails."""
from email.message import EmailMessage
from email.utils import formataddr
import smtplib
import ssl

from flask import current_app


def send_password_reset_otp(recipient: str, otp: str) -> None:
    """Send a password-reset OTP using the configured Gmail account."""
    send_otp(recipient, otp, "password reset")


def send_otp(recipient: str, otp: str, purpose: str) -> None:
    username = current_app.config["GMAIL_USERNAME"]
    app_password = current_app.config["GMAIL_APP_PASSWORD"]
    if not username or not app_password:
        raise RuntimeError("Configure the Gmail sender in backend/.env.")

    message = EmailMessage()
    message["Subject"] = f"Your PharmaSense {purpose} code"
    message["From"] = formataddr((current_app.config["GMAIL_SENDER_NAME"], username))
    message["To"] = recipient
    message.set_content(
        f"Your PharmaSense {purpose} code is: {otp}\n\n"
        "This code expires in 5 minutes and can be used only once.\n"
        "If you did not request a code, you can ignore this email.\n"
    )

    context = ssl.create_default_context()
    with smtplib.SMTP("smtp.gmail.com", 587, timeout=20) as server:
        server.ehlo()
        server.starttls(context=context)
        server.ehlo()
        server.login(username, app_password)
        server.send_message(message)
