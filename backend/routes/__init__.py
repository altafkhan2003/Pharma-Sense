"""Route blueprint registration."""
from .auth import bp as auth_bp
from .users import bp as users_bp
from .medicines import bp as medicines_bp
from .stock import bp as stock_bp
from .suppliers import bp as suppliers_bp
from .orders import bp as orders_bp
from .sales import bp as sales_bp
from .reports import bp as reports_bp
from .settings import bp as settings_bp
from .search import bp as search_bp

ALL_BLUEPRINTS = [
    auth_bp, users_bp, medicines_bp, stock_bp, suppliers_bp, orders_bp,
    sales_bp, reports_bp, settings_bp, search_bp,
]
