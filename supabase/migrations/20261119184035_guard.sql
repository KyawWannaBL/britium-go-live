DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261119184035. Stop and verify migration history before proceeding.';
END;
$guard$;
