SET NAMES utf8mb4;
SET time_zone = '+00:00';

-- DealerOps demo seed: fixtures for the 2026-12-15 title, Deal, fees, tax, balance and test-drive
-- change request. The rows are selected by dealership email, VIN and customer email so they remain
-- stable across databases with different auto-increment values. Existing user-entered values are
-- preserved where possible; --reset followed by the base seed restores the demo baseline.

SET @d01 = (SELECT id FROM dealer WHERE contact_email = 'sales@lakeshoreautosales.ca');
SET @d02 = (SELECT id FROM dealer WHERE contact_email = 'sales@northgatemotors.ca');
SET @d03 = (SELECT id FROM dealer WHERE contact_email = 'sales@mapleleafpreowned.ca');

-- DMS-31: demonstrate all four purchase-title values on current inventory.
UPDATE vehicle SET title_status = 'AS_IS'
WHERE dealer_id = @d01 AND vin = '3GCUKREC5JG425679' AND title_status IS NULL;
UPDATE vehicle SET title_status = 'CLEAN'
WHERE dealer_id = @d01 AND vin = '1FMCU9H60MUA41107' AND title_status IS NULL;
UPDATE vehicle SET title_status = 'REBUILT'
WHERE dealer_id = @d02 AND vin = '3TYGZ5AN6PT156924' AND title_status IS NULL;
UPDATE vehicle SET title_status = 'SALVAGE'
WHERE dealer_id = @d02 AND vin = 'WMWXR3C0XM2N97912' AND title_status IS NULL;

-- DMS-32, DMS-33, DMS-34 and DMS-37: a sold vehicle with a non-default tax rate,
-- named fee lines, discount, a separate sell title/condition and a partial payment.
UPDATE vehicle
SET title_status = COALESCE(title_status, 'AS_IS'),
    sold_hst = COALESCE(sold_hst, 1689.22),
    sold_office_fee = COALESCE(sold_office_fee, 899.00),
    sold_discount = COALESCE(sold_discount, 300.00),
    sold_hst_rate = COALESCE(sold_hst_rate, 0.13000),
    sold_title_status = COALESCE(sold_title_status, 'CLEAN'),
    sold_condition_code = COALESCE(sold_condition_code, 'CERTIFIED'),
    sold_by = COALESCE(sold_by, 'wei.morrison')
WHERE dealer_id = @d01 AND vin = '3MZBM1L75FM193583' AND status = 'SOLD';

INSERT INTO vehicle_sale_fee (dealer_id, vehicle_id, name, amount, line_no, created_at)
SELECT @d01, v.id, 'Extended warranty', 599.00, 0, '2026-12-15 18:00:00'
FROM vehicle v
WHERE v.dealer_id = @d01 AND v.vin = '3MZBM1L75FM193583'
  AND NOT EXISTS (SELECT 1 FROM vehicle_sale_fee f WHERE f.vehicle_id = v.id AND f.name = 'Extended warranty');
INSERT INTO vehicle_sale_fee (dealer_id, vehicle_id, name, amount, line_no, created_at)
SELECT @d01, v.id, 'Winter tires', 300.00, 1, '2026-12-15 18:00:00'
FROM vehicle v
WHERE v.dealer_id = @d01 AND v.vin = '3MZBM1L75FM193583'
  AND NOT EXISTS (SELECT 1 FROM vehicle_sale_fee f WHERE f.vehicle_id = v.id AND f.name = 'Winter tires');

INSERT INTO vehicle_payment (dealer_id, vehicle_id, amount, method, paid_on, note, recorded_by, created_at)
SELECT @d01, v.id, 5000.00, 'CASH', '2026-02-14', 'Deposit received at delivery', 'wei.morrison', '2026-12-15 18:05:00'
FROM vehicle v
WHERE v.dealer_id = @d01 AND v.vin = '3MZBM1L75FM193583'
  AND NOT EXISTS (SELECT 1 FROM vehicle_payment p WHERE p.vehicle_id = v.id AND p.amount = 5000.00 AND p.paid_on = '2026-02-14');

-- CRM-22: two independent test drives on one in-stock vehicle. Neither row creates ownership.
UPDATE customer SET status = 'TEST_DRIVE'
WHERE dealer_id = @d01 AND email IN ('elenanguyen32@icloud.com', 'omarli@sympatico.ca')
  AND (status IS NULL OR status <> 'PURCHASED');
INSERT INTO vehicle_test_drive (dealer_id, vehicle_id, customer_id, driven_on, note, recorded_by, created_at)
SELECT @d01, v.id, c.id, '2026-12-10', 'Customer compared highway handling.', 'wei.morrison', '2026-12-15 18:10:00'
FROM vehicle v JOIN customer c ON c.dealer_id = v.dealer_id AND c.email = 'elenanguyen32@icloud.com'
WHERE v.dealer_id = @d01 AND v.vin = '3GCUKREC5JG425679'
  AND NOT EXISTS (SELECT 1 FROM vehicle_test_drive t WHERE t.vehicle_id = v.id AND t.customer_id = c.id AND t.driven_on = '2026-12-10');
INSERT INTO vehicle_test_drive (dealer_id, vehicle_id, customer_id, driven_on, note, recorded_by, created_at)
SELECT @d01, v.id, c.id, '2026-12-12', 'Second customer drive; vehicle remains available.', 'emma.patel', '2026-12-15 18:15:00'
FROM vehicle v JOIN customer c ON c.dealer_id = v.dealer_id AND c.email = 'omarli@sympatico.ca'
WHERE v.dealer_id = @d01 AND v.vin = '3GCUKREC5JG425679'
  AND NOT EXISTS (SELECT 1 FROM vehicle_test_drive t WHERE t.vehicle_id = v.id AND t.customer_id = c.id AND t.driven_on = '2026-12-12');

-- DMS-25: historical return snapshot. The vehicle is currently in stock and has no live sale data.
INSERT INTO vehicle_sale_return
    (dealer_id, vehicle_id, reason, note, sold_on, sold_price, sold_hst, sold_hst_rate,
     sold_fee_total, sold_fees, sold_discount, sold_title_status, sold_condition_code,
     sold_total, sold_by, buyer_customer_id, sold_to_name, returned_by, returned_at)
SELECT @d03, v.id, 'DEAL_CANCELLED', 'Financing was not completed; vehicle returned to inventory.',
       '2026-09-01', 22000.00, 2886.00, 0.13000, 300.00,
       JSON_ARRAY(JSON_OBJECT('name', 'Documentation fee', 'amount', 300.00)), 100.00,
       'CLEAN', 'CERTIFIED', 25086.00, 'mateo.baker', NULL, 'Other buyer',
       'mateo.baker', '2026-12-15 18:20:00'
FROM vehicle v
WHERE v.dealer_id = @d03 AND v.vin = 'KMHLM4AG0MU194544'
  AND NOT EXISTS (SELECT 1 FROM vehicle_sale_return r WHERE r.vehicle_id = v.id AND r.sold_on = '2026-09-01');

