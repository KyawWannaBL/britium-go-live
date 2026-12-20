DO $guard$
BEGIN
  RAISE EXCEPTION 'Missing previously recorded version 20261127121536. Stop and verify migration history before proceeding.';
END;
$guard$;
