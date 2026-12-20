DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261115200316. Stop and verify migration history before proceeding.';
END;
$guard$;
