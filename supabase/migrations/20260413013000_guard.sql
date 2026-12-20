DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20260413013000. Stop and verify migration history before proceeding.';
END;
$guard$;
