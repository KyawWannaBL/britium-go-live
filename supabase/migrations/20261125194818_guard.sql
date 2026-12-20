DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261125194818. Stop and verify migration history before proceeding.';
END;
$guard$;
