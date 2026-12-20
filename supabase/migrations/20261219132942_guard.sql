DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261219132942. Stop and verify migration history before proceeding.';
END;
$guard$;
