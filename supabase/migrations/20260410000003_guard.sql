DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20260410000003. Stop and verify migration history before proceeding.';
END;
$guard$;
