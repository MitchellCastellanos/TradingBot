# Perfil del producto (GABAN)
| Dimensión | Valoración |
|---|---|
| Tipo | App **local privada** (API + SPA) de uso familiar; no SaaS |
| Exposición | Solo loopback `127.0.0.1`. **Repositorio público ≠ app local privada**: el repo (código + fixtures ficticios) puede ser público; los datos reales nunca están en él |
| Sensibilidad | Demo: ninguna (ficticia). Datos propios: **financiera personal, alta** → eleva requisitos antes de exponerla o abrir un piloto |
| Usuarios | 2 (Gabriela y Mitchell), un dispositivo de confianza (supuesto declarado) |
| Entornos | Demo (`demo.db`), Datos propios (`own.db`), CI (solo fixtures) |
| Proveedores | Ninguno (sin LLM, sin cotizaciones en vivo, sin conectores) |
| Localización | Montréal, Québec, Canadá · CAD · America/Toronto · español |
| Jurisdicción | Québec (Loi 25) / PIPEDA a evaluar si hay terceros; uso personal doméstico hoy |
| Criticidad | Baja-media: apoya decisiones, **no ejecuta operaciones**; un error de cálculo podría llevar a una mala decisión humana |
| Pagos | Ninguno |
| Nivel de riesgo (Foundation/Business/SaaS/High) | **Business-local** para Datos propios; reclasificar (posible *High Risk*, con revisión especializada independiente) antes de exponer datos reales a terceros o a red |
| Dueño | Mitchell (técnico) · Gabriela (producto) |
Reevaluar ante: nuevas rutas, proveedores, datos, roles, dependencias, localizaciones, ofertas o tracking.
