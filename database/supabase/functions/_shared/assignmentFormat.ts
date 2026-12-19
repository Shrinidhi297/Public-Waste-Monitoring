export function formatAssignmentRow(row: any): any {
  if (!row) return null;

  return {
    id: row.id,
    assignment_code: row.assignment_code,
    status: row.status,
    scheduled_date:
      row.scheduled_date instanceof Date
        ? row.scheduled_date.toISOString().slice(0, 10)
        : (typeof row.scheduled_date === 'string'
            ? row.scheduled_date.slice(0, 10)
            : null),
    notes: row.notes,
    started_at: row.started_at,
    completed_at: row.completed_at,
    created_at: row.created_at,
    updated_at: row.updated_at,

    // Flat identifiers
    driver_id: row.driver_id,
    vehicle_id: row.vehicle_id,
    report_id: row.report_id,
    bin_id: row.bin_id,
    ward_id: row.ward_id,

    // Vehicle nested object
    vehicle: row.vehicle_id
      ? {
          id: row.vehicle_id,
          vehicle_number: row.vehicle_number,
          vehicle_type: row.vehicle_type,
          capacity_kg:
            row.vehicle_capacity_kg !== null && row.vehicle_capacity_kg !== undefined
              ? Number(row.vehicle_capacity_kg)
              : null,
          status: row.vehicle_status,
        }
      : null,

    // Ward nested object
    ward: row.ward_id
      ? {
          id: row.ward_id,
          ward_number:
            row.ward_number !== null && row.ward_number !== undefined
              ? Number(row.ward_number)
              : null,
          name: row.ward_name,
          zone_name: row.zone_name,
        }
      : null,

    // Waste report nested object
    report: row.report_id
      ? {
          id: row.report_id,
          report_number: row.report_number,
          status: row.report_status,
          priority: row.report_priority,
          latitude:
            row.report_latitude !== null && row.report_latitude !== undefined
              ? Number(row.report_latitude)
              : null,
          longitude:
            row.report_longitude !== null && row.report_longitude !== undefined
              ? Number(row.report_longitude)
              : null,
          address_description: row.report_address,
          description: row.report_description,
          photo_url: row.report_photo_url,
          category: row.report_category_id
            ? {
                id: row.report_category_id,
                name: row.report_category_name,
                color_code: row.report_category_color,
              }
            : null,
        }
      : null,

    // Bin nested object
    bin: row.bin_id
      ? {
          id: row.bin_id,
          bin_code: row.bin_code,
          latitude:
            row.bin_latitude !== null && row.bin_latitude !== undefined
              ? Number(row.bin_latitude)
              : null,
          longitude:
            row.bin_longitude !== null && row.bin_longitude !== undefined
              ? Number(row.bin_longitude)
              : null,
          address_description: row.bin_address,
          capacity_liters:
            row.bin_capacity !== null && row.bin_capacity !== undefined
              ? Number(row.bin_capacity)
              : null,
          fill_level_percentage:
            row.bin_fill_level !== null && row.bin_fill_level !== undefined
              ? Number(row.bin_fill_level)
              : null,
          status: row.bin_status,
          category: row.bin_category_id
            ? {
                id: row.bin_category_id,
                name: row.bin_category_name,
                color_code: row.bin_category_color,
              }
            : null,
        }
      : null,

    // Collection record & supervisor verification nested object
    collection_record: row.record_id
      ? {
          id: row.record_id,
          collected_at: row.record_collected_at,
          weight_kg:
            row.record_weight_kg !== null && row.record_weight_kg !== undefined
              ? Number(row.record_weight_kg)
              : null,
          before_photo_url: row.record_before_photo_url,
          after_photo_url: row.record_after_photo_url,
          notes: row.record_notes,
          verification_status: row.record_verification_status,
          verified_at: row.record_verified_at,
          rejection_reason: row.record_rejection_reason,
          verified_by: row.record_verified_by,
        }
      : null,
  };
}
