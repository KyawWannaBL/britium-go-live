DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20260419063000. Stop and verify migration history before proceeding.';
END;
$guard$;
