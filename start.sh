#!/bin/bash
# تشغيل محلي: يستخدم DATABASE_URL من البيئة، وإلا PostgreSQL المضمّن (npm run pg:local)
export DATABASE_URL=${DATABASE_URL:-postgresql://postgres:postgres@127.0.0.1:5432/app_db}
exec npx next dev -H 0.0.0.0 -p 3000
