DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261126201644. Stop and verify migration history before proceeding.';
END;
$guard$;
