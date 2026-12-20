DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261219202853. Stop and verify migration history before proceeding.';
END;
$guard$;
