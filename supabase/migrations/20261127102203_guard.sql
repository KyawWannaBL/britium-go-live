DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261127102203. Stop and verify migration history before proceeding.';
END;
$guard$;
