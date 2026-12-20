DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261125194433. Stop and verify migration history before proceeding.';
END;
$guard$;
