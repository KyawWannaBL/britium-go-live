DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261217193653. Stop and verify migration history before proceeding.';
END;
$guard$;
