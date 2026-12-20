DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261126202040. Stop and verify migration history before proceeding.';
END;
$guard$;
