-- Two writes to external_results that must be all-or-nothing, and must not be
-- cut short by the API's row limit, so they run in the database.

-- ============================================================================
-- 1. Saving a reviewed import
-- ============================================================================
-- A ride whose certificate number the rider already has from the same club
-- (ignoring case) is updated; every other ride is inserted. One transaction:
-- if any row fails, nothing is saved, so a retry cannot duplicate the rides
-- that have no certificate number to match on.

CREATE FUNCTION import_external_results(
  p_rider_id UUID,
  p_admin_id UUID,
  p_source_url TEXT,
  p_rows JSONB
)
RETURNS TABLE (added INTEGER, updated INTEGER)
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  v_row JSONB;
  v_existing UUID;
  v_added INTEGER := 0;
  v_updated INTEGER := 0;
BEGIN
  -- Two imports for one rider run one after the other, so both see the
  -- other's rows when matching certificates.
  PERFORM 1 FROM riders WHERE id = p_rider_id FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'rider % not found', p_rider_id USING ERRCODE = 'foreign_key_violation';
  END IF;

  FOR v_row IN SELECT * FROM jsonb_array_elements(p_rows) LOOP
    v_existing := NULL;
    IF v_row->>'homologation_number' IS NOT NULL THEN
      SELECT id INTO v_existing
      FROM external_results
      WHERE rider_id = p_rider_id
        AND lower(organizer) = lower(v_row->>'organizer')
        AND lower(homologation_number) = lower(v_row->>'homologation_number');
    END IF;

    IF v_existing IS NOT NULL THEN
      UPDATE external_results SET
        ride_date = (v_row->>'ride_date')::DATE,
        organizer = v_row->>'organizer',
        region = v_row->>'region',
        event_name = v_row->>'event_name',
        event_type = v_row->>'event_type',
        distance_km = (v_row->>'distance_km')::INTEGER,
        finish_time = (v_row->>'finish_time')::INTERVAL,
        homologation_number = v_row->>'homologation_number',
        source_url = p_source_url
      WHERE id = v_existing;
      v_updated := v_updated + 1;
    ELSE
      INSERT INTO external_results (
        rider_id, ride_date, organizer, region, event_name, event_type, distance_km,
        finish_time, homologation_number, source_url, status, reviewed_by, reviewed_at, created_by
      ) VALUES (
        p_rider_id,
        (v_row->>'ride_date')::DATE,
        v_row->>'organizer',
        v_row->>'region',
        v_row->>'event_name',
        v_row->>'event_type',
        (v_row->>'distance_km')::INTEGER,
        (v_row->>'finish_time')::INTERVAL,
        v_row->>'homologation_number',
        p_source_url,
        'approved',
        p_admin_id,
        now(),
        p_admin_id
      );
      v_added := v_added + 1;
    END IF;
  END LOOP;

  RETURN QUERY SELECT v_added, v_updated;
END;
$$;

-- ============================================================================
-- 2. The last step of a rider merge
-- ============================================================================
-- Moves the merged-away riders' rides to the kept rider and deletes those
-- riders, in one transaction. The rider FK cascades, so a ride that was not
-- moved first would be deleted with its rider; doing the move here means no
-- row limit can leave rides behind. The source riders are locked first, which
-- makes a ride being added to one of them at the same moment wait and then
-- fail, instead of landing between the move and the delete and being lost.
--
-- A ride the kept rider already has (same club and certificate number,
-- ignoring case) is dropped, as is the later of two such rides among the
-- merged-away riders: the unique index allows one per rider.

CREATE FUNCTION finish_rider_merge(p_target UUID, p_sources UUID[])
RETURNS VOID
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  IF p_target = ANY (p_sources) THEN
    RAISE EXCEPTION 'the kept rider cannot also be deleted';
  END IF;

  PERFORM 1 FROM riders WHERE id = p_target OR id = ANY (p_sources) ORDER BY id FOR UPDATE;

  DELETE FROM external_results s
  WHERE s.rider_id = ANY (p_sources)
    AND s.homologation_number IS NOT NULL
    AND EXISTS (
      SELECT 1 FROM external_results t
      WHERE t.rider_id = p_target
        AND lower(t.organizer) = lower(s.organizer)
        AND lower(t.homologation_number) = lower(s.homologation_number)
    );

  DELETE FROM external_results s
  USING (
    SELECT id,
           row_number() OVER (
             PARTITION BY lower(organizer), lower(homologation_number)
             ORDER BY created_at, id
           ) AS rn
    FROM external_results
    WHERE rider_id = ANY (p_sources) AND homologation_number IS NOT NULL
  ) ranked
  WHERE s.id = ranked.id AND ranked.rn > 1;

  UPDATE external_results SET rider_id = p_target WHERE rider_id = ANY (p_sources);

  DELETE FROM riders WHERE id = ANY (p_sources);
END;
$$;

-- Admin code calls both with the service role. Nobody else may.
REVOKE ALL ON FUNCTION import_external_results(UUID, UUID, TEXT, JSONB) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION finish_rider_merge(UUID, UUID[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION import_external_results(UUID, UUID, TEXT, JSONB) TO service_role;
GRANT EXECUTE ON FUNCTION finish_rider_merge(UUID, UUID[]) TO service_role;
