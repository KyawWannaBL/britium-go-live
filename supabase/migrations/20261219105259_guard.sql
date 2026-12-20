DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261219105259. Stop and verify migration history before proceeding.';
END;
$guard$;
