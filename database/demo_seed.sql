-- ============================================================================
-- AI PHARMACY INVENTORY SYSTEM
-- Realistic Demo Seed Data: 5 Branches & 30 Distinct Medicines
-- ============================================================================
-- Note: Assumes schema.sql (v1.1) and seed.sql have been executed.
-- Intentionally creates NO 'admin' user so POST /api/auth/setup-admin
-- remains available for first-time system handover.
-- ============================================================================

USE pharmacy_inventory;

-- ----------------------------------------------------------------------------
-- 1. BRANCHES (5 Branches)
-- ----------------------------------------------------------------------------
INSERT INTO branches (branch_id, branch_name, branch_code, address, phone, is_active) VALUES
    (1, 'Main Branch - Nasr City', 'MAIN-001', '14 Abbas El Akkad St, Nasr City, Cairo', '+20-2-2271-1001', TRUE),
    (2, 'Maadi Branch', 'MAADI-002', '25 Road 9, Maadi, Cairo', '+20-2-2358-2002', TRUE),
    (3, 'Zamalek Branch', 'ZAM-003', '18 26th of July Corridor, Zamalek, Cairo', '+20-2-2735-3003', TRUE),
    (4, 'Alexandria Semouha Branch', 'ALEX-004', '42 Victor Emmanuel Sq, Semouha, Alexandria', '+20-3-4201-4004', TRUE),
    (5, 'Giza Dokki Branch', 'GIZA-005', '71 Mohi El Din Abu El Ezz St, Dokki, Giza', '+20-2-3336-5005', TRUE)
ON DUPLICATE KEY UPDATE
    branch_name = VALUES(branch_name),
    address = VALUES(address),
    phone = VALUES(phone),
    is_active = VALUES(is_active);

-- ----------------------------------------------------------------------------
-- 2. CATEGORIES (7 Categories)
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO categories (category_id, category_name, description) VALUES
    (1, 'Antibiotics', 'Prescription antibacterial and antimicrobial medications'),
    (2, 'Analgesics & Antipyretics', 'Pain relievers, anti-inflammatory, and fever reducers'),
    (3, 'Cardiovascular', 'Blood pressure, cholesterol, and heart medications'),
    (4, 'Diabetes & Endocrine', 'Insulin and oral hypoglycemic agents'),
    (5, 'Respiratory & Allergy', 'Inhalers, antihistamines, and cough preparations'),
    (6, 'Gastrointestinal', 'Antacids, PPIs, and digestive health medications'),
    (7, 'Vitamins & Supplements', 'Essential vitamins, minerals, and immunity boosters');

-- ----------------------------------------------------------------------------
-- 3. MEDICINES (30 Distinct Medicines)
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO medicines
    (medicine_id, category_id, medicine_name, generic_name, barcode, manufacturer, unit, minimum_stock, is_controlled, criticality, is_active)
VALUES
    -- Antibiotics (1-5)
    (1,  1, 'Augmentin 1g Tablets',         'Amoxicillin / Clavulanic Acid', '6221000000011', 'GSK',           'box',    20, FALSE, 3, TRUE),
    (2,  1, 'Amoxil 500mg Capsules',        'Amoxicillin',                   '6221000000028', 'GSK',           'box',    25, FALSE, 2, TRUE),
    (3,  1, 'Zithromax 500mg Tablets',      'Azithromycin',                  '6221000000035', 'Pfizer',        'box',    15, FALSE, 3, TRUE),
    (4,  1, 'Ciprofar 500mg Tablets',       'Ciprofloxacin',                 '6221000000042', 'Pharco',        'box',    15, FALSE, 2, TRUE),
    (5,  1, 'Cefotax 1g Vial',              'Cefotaxime',                    '6221000000059', 'EIPICO',        'vial',   12, FALSE, 3, TRUE),

    -- Analgesics & Antipyretics (6-10)
    (6,  2, 'Panadol Extra 500mg',          'Paracetamol / Caffeine',        '6221000000066', 'GSK',           'box',    40, FALSE, 2, TRUE),
    (7,  2, 'Cataflam 50mg Tablets',        'Diclofenac Potassium',          '6221000000073', 'Novartis',      'box',    30, FALSE, 2, TRUE),
    (8,  2, 'Brufen 400mg Tablets',         'Ibuprofen',                     '6221000000080', 'Abbott',        'box',    30, FALSE, 2, TRUE),
    (9,  2, 'Tramadol 50mg Capsules',       'Tramadol HCl',                  '6221000000097', 'Adwia',         'box',    10, TRUE,  3, TRUE),
    (10, 2, 'Voltaren 75mg Ampoules',       'Diclofenac Sodium',             '6221000000103', 'Novartis',      'box',    15, FALSE, 2, TRUE),

    -- Cardiovascular (11-15)
    (11, 3, 'Concor 5mg Tablets',           'Bisoprolol Fumarate',           '6221000000110', 'Merck',         'box',    25, FALSE, 3, TRUE),
    (12, 3, 'Plavix 75mg Tablets',          'Clopidogrel',                   '6221000000127', 'Sanofi',        'box',    20, FALSE, 3, TRUE),
    (13, 3, 'Lipitor 20mg Tablets',         'Atorvastatin',                  '6221000000134', 'Pfizer',        'box',    25, FALSE, 2, TRUE),
    (14, 3, 'Tritace 5mg Tablets',          'Ramipril',                      '6221000000141', 'Sanofi',        'box',    20, FALSE, 3, TRUE),
    (15, 3, 'Lasix 40mg Tablets',           'Furosemide',                    '6221000000158', 'Sanofi',        'box',    20, FALSE, 3, TRUE),

    -- Diabetes & Endocrine (16-19)
    (16, 4, 'Glucophage 1000mg Tablets',    'Metformin HCl',                 '6221000000165', 'Merck',         'box',    30, FALSE, 3, TRUE),
    (17, 4, 'Lantus SoloStar Pen',          'Insulin Glargine',              '6221000000172', 'Sanofi',        'pen',    15, FALSE, 3, TRUE),
    (18, 4, 'Janumet 50/1000mg Tablets',    'Sitagliptin / Metformin',       '6221000000189', 'MSD',           'box',    15, FALSE, 2, TRUE),
    (19, 4, 'Eltroxin 50mcg Tablets',       'Levothyroxine Sodium',          '6221000000196', 'Aspen',         'bottle', 15, FALSE, 2, TRUE),

    -- Respiratory & Allergy (20-23)
    (20, 5, 'Ventolin Evohaler 100mcg',     'Salbutamol',                    '6221000000202', 'GSK',           'inhaler',20, FALSE, 3, TRUE),
    (21, 5, 'Symbicort Turbuhaler 160/4.5', 'Budesonide / Formoterol',       '6221000000219', 'AstraZeneca',   'inhaler',12, FALSE, 3, TRUE),
    (22, 5, 'Telfast 180mg Tablets',        'Fexofenadine HCl',              '6221000000226', 'Sanofi',        'box',    25, FALSE, 1, TRUE),
    (23, 5, 'Zyrtec 10mg Tablets',          'Cetirizine HCl',                '6221000000233', 'UCB',           'box',    25, FALSE, 1, TRUE),

    -- Gastrointestinal (24-27)
    (24, 6, 'Controloc 40mg Tablets',       'Pantoprazole',                  '6221000000240', 'Takeda',        'box',    25, FALSE, 2, TRUE),
    (25, 6, 'Nexium 40mg Tablets',          'Esomeprazole',                  '6221000000257', 'AstraZeneca',   'box',    25, FALSE, 2, TRUE),
    (26, 6, 'Antinal 200mg Capsules',       'Nifuroxazide',                  '6221000000264', 'Amoun',         'box',    30, FALSE, 2, TRUE),
    (27, 6, 'Motilium 10mg Tablets',        'Domperidone',                   '6221000000271', 'Janssen',       'box',    20, FALSE, 1, TRUE),

    -- Vitamins & Supplements (28-30)
    (28, 7, 'Centrum Silver Tablets',       'Multivitamins & Minerals',      '6221000000288', 'Haleon',        'bottle', 15, FALSE, 1, TRUE),
    (29, 7, 'Vitamin D3 5000 IU',           'Cholecalciferol',               '6221000000295', 'Limitless',     'box',    20, FALSE, 1, TRUE),
    (30, 7, 'Feroglobin B12 Capsules',      'Iron / Folic Acid / B12',       '6221000000301', 'Vitabiotics',   'box',    20, FALSE, 1, TRUE);

-- ----------------------------------------------------------------------------
-- 4. SUPPLIERS (4 Suppliers)
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO suppliers (supplier_id, supplier_name, contact_person, phone, email, address, is_active) VALUES
    (1, 'Ibnsina Pharma',      'Tarek Mansour',   '+20-2-2614-1100', 'orders@ibnsina.demo.local',   '10th of Ramadan Industrial Zone', TRUE),
    (2, 'United Company of Pharmacists (UCP)', 'Heba Nabil', '+20-2-2401-2200', 'supply@ucp.demo.local', 'Obour City Logistics Hub', TRUE),
    (3, 'Multipharma Egypt',   'Karim Adel',      '+20-2-2525-3300', 'sales@multipharma.demo.local','Katameya Ring Road, Cairo', TRUE),
    (4, 'Delta Medical Supply','Mona Samir',      '+20-3-4870-4400', 'info@deltamed.demo.local',    'Borg El Arab, Alexandria', TRUE);

-- ----------------------------------------------------------------------------
-- 5. SAMPLE BRANCH STAFF (Non-admin users; password = DemoUser123! hashed)
--    Password hash is bcrypt(10) for 'DemoUser123!'
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO users (user_id, branch_id, role_id, full_name, email, password_hash, account_status) VALUES
    (1, 1, 2, 'Omar Hassan (Main Manager)',    'manager.main@pharmacy.local',  '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW', 'active'),
    (2, 2, 2, 'Sara Mahmoud (Maadi Manager)',  'manager.maadi@pharmacy.local', '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW', 'active'),
    (3, 1, 3, 'Nour El-Din (Main Pharmacist)', 'pharm.main@pharmacy.local',    '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW', 'active'),
    (4, 3, 4, 'Youssef Ali (Zamalek Staff)',   'staff.zamalek@pharmacy.local', '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW', 'active'),
    (5, 4, 3, 'Salma Khaled (Alex Pending)',   'pharm.alex@pharmacy.local',    '$2b$10$EixZaYVK1fsbw1ZfbX3OXePaWxn96p36WQoeG6Lruj3vjPGga31lW', 'pending');

-- ----------------------------------------------------------------------------
-- 6. BATCHES (35 Batches across the 30 medicines, with varied expiry dates)
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO batches (batch_id, medicine_id, batch_number, expiry_date, purchase_price, selling_price) VALUES
    (1,  1,  'AUG-2027-A', DATE_ADD(CURDATE(), INTERVAL 420 DAY),  85.00, 115.00),
    (2,  1,  'AUG-SOON-B', DATE_ADD(CURDATE(), INTERVAL 20 DAY),   82.00, 115.00),
    (3,  2,  'AMX-2027-A', DATE_ADD(CURDATE(), INTERVAL 365 DAY),  42.00,  60.00),
    (4,  3,  'ZIT-2027-A', DATE_ADD(CURDATE(), INTERVAL 300 DAY),  68.00,  95.00),
    (5,  4,  'CIP-2027-A', DATE_ADD(CURDATE(), INTERVAL 280 DAY),  38.00,  55.00),
    (6,  5,  'CEF-2026-E', DATE_ADD(CURDATE(), INTERVAL 15 DAY),   45.00,  65.00),
    (7,  6,  'PAN-2028-A', DATE_ADD(CURDATE(), INTERVAL 600 DAY),  30.00,  45.00),
    (8,  6,  'PAN-EXP-Z',  DATE_SUB(CURDATE(), INTERVAL 10 DAY),   28.00,  45.00),
    (9,  7,  'CAT-2027-A', DATE_ADD(CURDATE(), INTERVAL 350 DAY),  40.00,  58.00),
    (10, 8,  'BRU-2027-A', DATE_ADD(CURDATE(), INTERVAL 400 DAY),  32.00,  48.00),
    (11, 9,  'TRM-2027-A', DATE_ADD(CURDATE(), INTERVAL 250 DAY),  55.00,  80.00),
    (12, 10, 'VOL-2027-A', DATE_ADD(CURDATE(), INTERVAL 310 DAY),  50.00,  72.00),
    (13, 11, 'CON-2028-A', DATE_ADD(CURDATE(), INTERVAL 520 DAY),  62.00,  88.00),
    (14, 12, 'PLA-2027-A', DATE_ADD(CURDATE(), INTERVAL 390 DAY), 145.00, 195.00),
    (15, 13, 'LIP-2028-A', DATE_ADD(CURDATE(), INTERVAL 480 DAY), 110.00, 150.00),
    (16, 14, 'TRI-2027-A', DATE_ADD(CURDATE(), INTERVAL 330 DAY),  74.00, 102.00),
    (17, 15, 'LAS-2027-A', DATE_ADD(CURDATE(), INTERVAL 410 DAY),  22.00,  34.00),
    (18, 16, 'GLU-2028-A', DATE_ADD(CURDATE(), INTERVAL 540 DAY),  48.00,  68.00),
    (19, 17, 'LAN-2026-S', DATE_ADD(CURDATE(), INTERVAL 22 DAY),  290.00, 360.00),
    (20, 17, 'LAN-2027-B', DATE_ADD(CURDATE(), INTERVAL 240 DAY), 295.00, 360.00),
    (21, 18, 'JAN-2027-A', DATE_ADD(CURDATE(), INTERVAL 370 DAY), 180.00, 235.00),
    (22, 19, 'ELT-2028-A', DATE_ADD(CURDATE(), INTERVAL 500 DAY),  55.00,  78.00),
    (23, 20, 'VEN-2027-A', DATE_ADD(CURDATE(), INTERVAL 340 DAY),  75.00, 105.00),
    (24, 21, 'SYM-2027-A', DATE_ADD(CURDATE(), INTERVAL 290 DAY), 240.00, 310.00),
    (25, 22, 'TEL-2027-A', DATE_ADD(CURDATE(), INTERVAL 430 DAY),  64.00,  90.00),
    (26, 23, 'ZYR-2028-A', DATE_ADD(CURDATE(), INTERVAL 460 DAY),  44.00,  64.00),
    (27, 24, 'CTR-2027-A', DATE_ADD(CURDATE(), INTERVAL 380 DAY),  92.00, 128.00),
    (28, 25, 'NEX-2027-A', DATE_ADD(CURDATE(), INTERVAL 410 DAY), 120.00, 165.00),
    (29, 26, 'ANT-2028-A', DATE_ADD(CURDATE(), INTERVAL 550 DAY),  26.00,  39.00),
    (30, 27, 'MOT-2027-A', DATE_ADD(CURDATE(), INTERVAL 320 DAY),  35.00,  52.00),
    (31, 28, 'CEN-2028-A', DATE_ADD(CURDATE(), INTERVAL 610 DAY), 210.00, 280.00),
    (32, 29, 'VD3-2028-A', DATE_ADD(CURDATE(), INTERVAL 590 DAY),  85.00, 120.00),
    (33, 30, 'FER-2027-A', DATE_ADD(CURDATE(), INTERVAL 360 DAY),  95.00, 135.00),
    (34, 3,  'ZIT-EXP-Z',  DATE_SUB(CURDATE(), INTERVAL 5 DAY),    65.00,  95.00),
    (35, 24, 'CTR-2028-B', DATE_ADD(CURDATE(), INTERVAL 620 DAY),  94.00, 128.00);

-- ----------------------------------------------------------------------------
-- 7. INVENTORY ACROSS ALL 5 BRANCHES
--    Includes surplus in Main/Alex and intentional shortages in Maadi/Zamalek/Giza
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO inventory (branch_id, batch_id, quantity, reserved_quantity) VALUES
    -- Branch 1 (Main Branch - High stock / Surplus for several medicines)
    (1, 1, 95, 0),  (1, 2, 12, 0),  (1, 3, 80, 0),  (1, 4, 60, 0),  (1, 5, 45, 0),
    (1, 6, 30, 0),  (1, 7, 140, 0), (1, 8, 5, 0),   (1, 9, 75, 0),  (1, 10, 85, 0),
    (1, 11, 18, 0), (1, 12, 40, 0), (1, 13, 70, 0), (1, 14, 55, 0), (1, 15, 65, 0),
    (1, 16, 50, 0), (1, 17, 60, 0), (1, 18, 90, 0), (1, 19, 10, 0), (1, 20, 45, 0),
    (1, 21, 35, 0), (1, 22, 40, 0), (1, 23, 60, 0), (1, 24, 32, 0), (1, 25, 70, 0),
    (1, 26, 65, 0), (1, 27, 80, 0), (1, 28, 70, 0), (1, 29, 95, 0), (1, 30, 55, 0),
    (1, 31, 40, 0), (1, 32, 55, 0), (1, 33, 50, 0),

    -- Branch 2 (Maadi Branch - Low stock on Augmentin #1, Ventolin #20, Lantus #17)
    (2, 1, 6, 0),   (2, 3, 35, 0),  (2, 4, 22, 0),  (2, 7, 55, 0),  (2, 9, 40, 0),
    (2, 10, 38, 0), (2, 13, 30, 0), (2, 14, 25, 0), (2, 18, 42, 0), (2, 20, 4, 0),
    (2, 23, 5, 0),  (2, 25, 32, 0), (2, 27, 30, 0), (2, 29, 44, 0), (2, 32, 28, 0),

    -- Branch 3 (Zamalek Branch - Low stock on Panadol #6, Controloc #24, Concor #11)
    (3, 1, 28, 0),  (3, 4, 18, 0),  (3, 5, 22, 0),  (3, 7, 15, 0),  (3, 13, 8, 0),
    (3, 15, 35, 0), (3, 18, 38, 0), (3, 21, 20, 0), (3, 24, 18, 0), (3, 27, 9, 0),
    (3, 28, 34, 0), (3, 31, 22, 0), (3, 33, 26, 0), (3, 34, 4, 0),

    -- Branch 4 (Alexandria Semouha - Surplus on Glucophage #16, Nexium #25, Vitamin D3 #29)
    (4, 1, 45, 0),  (4, 3, 50, 0),  (4, 7, 90, 0),  (4, 10, 50, 0), (4, 13, 48, 0),
    (4, 16, 30, 0), (4, 18, 110, 0),(4, 20, 35, 0), (4, 23, 45, 0), (4, 26, 40, 0),
    (4, 28, 95, 0), (4, 32, 85, 0), (4, 35, 60, 0),

    -- Branch 5 (Giza Dokki - Low stock on Zithromax #3, Plavix #12, Symbicort #21)
    (5, 1, 24, 0),  (5, 4, 3, 0),   (5, 7, 48, 0),  (5, 9, 34, 0),  (5, 14, 5, 0),
    (5, 18, 36, 0), (5, 20, 22, 0), (5, 24, 2, 0),  (5, 25, 28, 0), (5, 29, 35, 0),
    (5, 30, 25, 0), (5, 33, 24, 0);

-- ----------------------------------------------------------------------------
-- 8. SAMPLE PURCHASES, SALES, MOVEMENTS, AI RECOMMENDATIONS & NOTIFICATIONS
-- ----------------------------------------------------------------------------
INSERT IGNORE INTO purchases (purchase_id, branch_id, supplier_id, requested_by, approved_by, status, total_amount, notes, approved_at) VALUES
    (1, 1, 1, 1, 1, 'received', 8500.00, 'Monthly main branch antibiotics restock', NOW()),
    (2, 2, 2, 2, NULL, 'pending', 3600.00, 'Urgent Maadi branch restock request', NULL);

INSERT IGNORE INTO purchase_items (purchase_item_id, purchase_id, medicine_id, quantity, received_quantity, unit_cost) VALUES
    (1, 1, 1, 100, 100, 85.00),
    (2, 2, 1, 30, 0, 85.00),
    (3, 2, 20, 14, 0, 75.00);

INSERT IGNORE INTO sales (sale_id, branch_id, sold_by, total_amount, notes) VALUES
    (1, 1, 3, 685.00, 'Morning prescriptions'),
    (2, 2, 2, 450.00, 'Walk-in patients');

INSERT IGNORE INTO sale_items (sale_item_id, sale_id, batch_id, quantity, unit_price, line_total) VALUES
    (1, 1, 1, 4, 115.00, 460.00),
    (2, 1, 7, 5, 45.00, 225.00),
    (3, 2, 7, 10, 45.00, 450.00);

INSERT IGNORE INTO stock_movements (branch_id, batch_id, movement_type, quantity, reference_type, reference_id, performed_by, notes) VALUES
    (1, 1, 'purchase', 100, 'purchase', 1, 1, 'Received purchase #1'),
    (1, 1, 'sale', 4, 'sale', 1, 3, 'Sold 4 boxes'),
    (1, 7, 'sale', 5, 'sale', 1, 3, 'Sold 5 boxes'),
    (2, 7, 'sale', 10, 'sale', 2, 2, 'Sold 10 boxes');

INSERT IGNORE INTO ai_recommendations
    (recommendation_id, recommendation_type, target_branch_id, source_branch_id, medicine_id, recommended_quantity, estimated_daily_demand, current_stock_snapshot, confidence_score, reason, validation_notes, agent_name, status)
VALUES
    (1, 'transfer', 2, 1, 1, 20, 2.80, 6, 94.50, 'Maadi Branch Augmentin 1g stock (6) is below minimum (20); Main Branch holds 95 usable units.', 'Verified non-expired batch AUG-2027-A available in Main Branch.', 'Agent 3 - Validation', 'pending'),
    (2, 'transfer', 5, 1, 3, 15, 1.90, 3, 91.20, 'Giza Dokki Zithromax stock (3) is critically low; Main Branch holds 60 usable units.', 'FEFO batch ZIT-2027-A validated.', 'Agent 3 - Validation', 'pending'),
    (3, 'purchase', 3, NULL, 24, 25, 2.20, 9, 88.00, 'Zamalek Controloc 40mg below minimum (25) with steady daily demand.', 'Recommended direct supplier purchase.', 'Agent 3 - Validation', 'pending');

INSERT IGNORE INTO notifications (notification_id, branch_id, user_id, role_name, title, message, entity_type, entity_id, is_read) VALUES
    (1, 2, NULL, 'manager', 'New AI Transfer Recommendation', 'Augmentin 1g: recommended transfer of 20 boxes from Main Branch to Maadi Branch.', 'ai_recommendation', 1, FALSE),
    (2, 5, NULL, 'manager', 'New AI Transfer Recommendation', 'Zithromax 500mg: recommended transfer of 15 boxes from Main Branch to Giza Dokki Branch.', 'ai_recommendation', 2, FALSE),
    (3, 3, NULL, 'manager', 'New AI Purchase Recommendation', 'Controloc 40mg: recommended purchase of 25 boxes for Zamalek Branch.', 'ai_recommendation', 3, FALSE);
