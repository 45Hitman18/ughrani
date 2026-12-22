from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_env: str = "development"
    database_url: str = "postgresql+psycopg://ughrani:ughrani@localhost:5432/ughrani"
    cors_origins: str = "http://localhost:3000"
    tz: str = "Asia/Kolkata"

    session_cookie_name: str = "ughrani_session"
    session_ttl_hours: int = 168  # 7 days
    cookie_secure: bool = True
    cookie_samesite: str = "lax"

    login_rate_limit_attempts: int = 5
    login_rate_limit_window_seconds: int = 60

    upload_dir: str = "uploads"
    frontend_url: str = "http://localhost:3000"

    @property
    def cors_origin_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]


settings = Settings()
