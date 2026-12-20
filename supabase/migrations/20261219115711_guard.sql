DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261219115711. Stop and verify migration history before proceeding.';
END;
$guard$;
