DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261119184936. Stop and verify migration history before proceeding.';
END;
$guard$;
