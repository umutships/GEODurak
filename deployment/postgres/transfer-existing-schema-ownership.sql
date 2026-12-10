-- Run only after a verified backup, as a database administrator, on the
-- existing application database. This changes object ownership, not data.
DO $$
DECLARE
  item RECORD;
BEGIN
  FOR item IN
    SELECT tablename
    FROM pg_tables
    WHERE schemaname = 'public'
  LOOP
    EXECUTE format('ALTER TABLE public.%I OWNER TO geodurak_migrator', item.tablename);
  END LOOP;

  FOR item IN
    SELECT sequence_name
    FROM information_schema.sequences
    WHERE sequence_schema = 'public'
  LOOP
    EXECUTE format('ALTER SEQUENCE public.%I OWNER TO geodurak_migrator', item.sequence_name);
  END LOOP;

  FOR item IN
    SELECT t.typname
    FROM pg_type t
    JOIN pg_namespace n ON n.oid = t.typnamespace
    WHERE n.nspname = 'public'
      AND t.typtype = 'e'
  LOOP
    EXECUTE format('ALTER TYPE public.%I OWNER TO geodurak_migrator', item.typname);
  END LOOP;
END
$$;

ALTER SCHEMA public OWNER TO geodurak_migrator;
GRANT CONNECT ON DATABASE geodurak_db TO geodurak_app;
GRANT CONNECT ON DATABASE geodurak_db TO geodurak_migrator;
GRANT USAGE ON SCHEMA public TO geodurak_app;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO geodurak_app;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO geodurak_app;
ALTER DEFAULT PRIVILEGES FOR ROLE geodurak_migrator IN SCHEMA public
  GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO geodurak_app;
ALTER DEFAULT PRIVILEGES FOR ROLE geodurak_migrator IN SCHEMA public
  GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO geodurak_app;
