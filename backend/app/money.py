"""Dinero exacto. Nunca float. Redondeo: ROUND_HALF_UP a centavos, solo al presentar/registrar."""
from decimal import ROUND_HALF_UP, Decimal, InvalidOperation

CENT = Decimal("0.01")
QTY = Decimal("0.00000001")
ZERO = Decimal("0")


def D(x: object) -> Decimal:
    if isinstance(x, float):
        raise TypeError("float no permitido para dinero/cantidades")
    if isinstance(x, Decimal):
        return x
    try:
        v = Decimal(str(x).strip())
    except InvalidOperation as e:
        raise ValueError(f"número inválido: {x!r}") from e
    if not v.is_finite():
        raise ValueError("número no finito")
    return v


def cad(x: Decimal) -> Decimal:
    return x.quantize(CENT, rounding=ROUND_HALF_UP)


def s(x: Decimal) -> str:
    """Serializa con 2 decimales para CAD."""
    return format(cad(x), "f")


def sq(x: Decimal) -> str:
    """Serializa cantidades (hasta 8 decimales, sin ceros sobrantes)."""
    t = format(x.quantize(QTY, rounding=ROUND_HALF_UP), "f")
    return t.rstrip("0").rstrip(".") if "." in t else t


def t(x: Decimal) -> str:
    """Formato para frases: CAD con separador de miles (1,300.00). Los campos de datos usan `s`."""
    return f"{cad(x):,.2f}"
