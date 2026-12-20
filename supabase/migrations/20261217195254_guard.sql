DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261217195254. Stop and verify migration history before proceeding.';
END;
$guard$;
