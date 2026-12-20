DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261119183133. Stop and verify migration history before proceeding.';
END;
$guard$;
