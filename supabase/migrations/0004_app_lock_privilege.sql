-- Row locks (SELECT ... FOR UPDATE) on profiles require UPDATE on at least one column.
-- Grant only the harmless timestamp column: the app role still cannot change role,
-- email, display name or is_active (those remain operator-only, PRD §2.1).
grant update (updated_at) on shelfos.profiles to shelfos_app;
