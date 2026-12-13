CREATE DATABASE IF NOT EXISTS `imtfpedia` DEFAULT CHARACTER SET utf8mb4 COLLATE utf8mb4_general_ci;

USE `imtfpedia`;
CREATE TABLE IF NOT EXISTS `games` (
  `id_game` int(11) NOT NULL,
  `name` varchar(100) NOT NULL,
  `slug` varchar(100) NOT NULL,
  `publisher` varchar(100) DEFAULT NULL,
  `description` text DEFAULT NULL,
  `currency_name` varchar(50) NOT NULL DEFAULT 'Diamonds',
  `user_id_label` varchar(50) NOT NULL DEFAULT 'User ID',
  `requires_zone_id` tinyint(1) NOT NULL DEFAULT 0,
  `thumbnail_url` varchar(255) DEFAULT NULL,
  `banner_url` varchar(255) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp(),
  `api_code` varchar(20) DEFAULT NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `games` (`id_game`, `name`, `slug`, `publisher`, `description`, `currency_name`, `user_id_label`, `requires_zone_id`, `thumbnail_url`, `banner_url`, `is_active`, `created_at`, `updated_at`, `api_code`) VALUES
(1, 'Mobile Legends: Bang Bang', 'mobile-legends', 'Moonton', NULL, 'Diamonds', 'User ID', 1, 'https://cdn1.codashop.com/S/content/mobile/images/product-tiles/MLBB-2025-tiles-178x178.jpg', 'https://res.cloudinary.com/h2lxhoji/image/upload/f_auto,q_auto/WhatsApp_Image_2026-12-13_at_03.23.02_1', 1, '2026-11-20 15:32:29', '2026-11-26 20:54:35', 'ml'),
(2, 'Free Fire', 'free-fire', 'Garena', NULL, 'Diamonds', 'Player ID', 0, 'https://cdn1.codashop.com/S/content/mobile/images/product-tiles/Free_Fire_Lapak_178x178.png', 'https://res.cloudinary.com/h2lxhoji/image/upload/f_auto,q_auto/WhatsApp_Image_2026-12-13_at_03.23.02_2', 1, '2026-11-20 15:32:29', '2026-11-26 20:54:51', 'ff');

CREATE TABLE IF NOT EXISTS `payments` (
  `id_payment` bigint(20) NOT NULL,
  `id_transaction` bigint(20) NOT NULL,
  `gateway` varchar(30) NOT NULL,
  `gateway_reference` varchar(100) DEFAULT NULL,
  `payment_code` varchar(100) DEFAULT NULL,
  `payment_url` varchar(255) DEFAULT NULL,
  `qr_string` text DEFAULT NULL,
  `amount` decimal(12,2) NOT NULL,
  `status` enum('unpaid','paid','expired','failed','refunded') NOT NULL DEFAULT 'unpaid',
  `expired_at` datetime DEFAULT NULL,
  `paid_at` datetime DEFAULT NULL,
  `raw_response` longtext CHARACTER SET utf8mb4 COLLATE utf8mb4_bin DEFAULT NULL CHECK (json_valid(`raw_response`)),
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS `payment_methods` (
  `id_payment_method` int(11) NOT NULL,
  `code` varchar(30) NOT NULL,
  `name` varchar(50) NOT NULL,
  `type` enum('qris','e_wallet','virtual_account','retail','pulsa') NOT NULL,
  `logo_url` varchar(255) DEFAULT NULL,
  `fee_flat` decimal(12,2) NOT NULL DEFAULT 0.00,
  `fee_percent` decimal(5,2) NOT NULL DEFAULT 0.00,
  `min_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `max_amount` decimal(12,2) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `sort_order` int(11) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `payment_methods` (`id_payment_method`, `code`, `name`, `type`, `logo_url`, `fee_flat`, `fee_percent`, `min_amount`, `max_amount`, `is_active`, `sort_order`) VALUES
(1, 'qris', 'QRIS', 'qris', 'https://xendit.co/wp-content/uploads/2020/03/iconQris.png', 0.00, 0.01, 1000.00, 5000000.00, 1, 1),
(2, 'gopay', 'GoPay', 'e_wallet', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/6/65/Gopay_logo_%282019%29.svg/3840px-Gopay_logo_%282019%29.svg.png?utm_source=id.wikipedia.org&utm_campaign=index&utm_content=thumbnail', 0.00, 0.01, 1000.00, 10000000.00, 1, 4),
(3, 'shopeepay', 'ShopeePay', 'e_wallet', 'https://zonalogo.com/assets/logo-shopeepay.webp', 0.00, 0.01, 1000.00, 5000000.00, 1, 5),
(4, 'alfamart', 'Alfamart', 'retail', 'https://upload.wikimedia.org/wikipedia/commons/9/9e/ALFAMART_LOGO_BARU.png?utm_source=id.wikipedia.org&utm_campaign=index&utm_content=original', 6000.00, 0.00, 10000.00, 2500000.00, 1, 6),
(5, 'indomaret', 'Indomaret', 'retail', 'https://upload.wikimedia.org/wikipedia/commons/9/9d/Logo_Indomaret.png?utm_source=id.wikipedia.org&utm_campaign=index&utm_content=original', 6000.00, 0.00, 10000.00, 2500000.00, 1, 7),
(6, 'bca_va', 'BCA Virtual Account', 'virtual_account', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/5/5c/Bank_Central_Asia.svg/1280px-Bank_Central_Asia.svg.png?utm_source=id.wikipedia.org&utm_campaign=index&utm_content=thumbnail', 4000.00, 0.00, 10000.00, 10000000.00, 1, 8),
(7, 'bri_va', 'BRI Virtual Account', 'virtual_account', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/9/9a/BRI_2025_%28with_full_name%29.svg/3840px-BRI_2025_%28with_full_name%29.svg.png?utm_source=id.wikipedia.org&utm_campaign=index&utm_content=thumbnail', 4000.00, 0.00, 10000.00, 10000000.00, 1, 9),
(8, 'mandiri_va', 'Mandiri Virtual Account', 'virtual_account', 'https://thumb.wikimedia.org/wikipedia/commons/thumb/a/ad/Bank_Mandiri_logo_2016.svg/3840px-Bank_Mandiri_logo_2016.svg.png?utm_source=id.wikipedia.org&utm_campaign=index&utm_content=thumbnail', 4000.00, 0.00, 10000.00, 10000000.00, 1, 10);

CREATE TABLE IF NOT EXISTS `products` (
  `id_product` int(11) NOT NULL,
  `id_category` int(11) NOT NULL,
  `sku_code` varchar(50) NOT NULL,
  `name` varchar(100) NOT NULL,
  `base_amount` int(11) NOT NULL DEFAULT 0,
  `bonus_amount` int(11) NOT NULL DEFAULT 0,
  `cost_price` decimal(12,2) NOT NULL,
  `price` decimal(12,2) NOT NULL,
  `image_url` varchar(255) DEFAULT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1,
  `sort_order` int(11) NOT NULL DEFAULT 0,
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ;

INSERT INTO `products` (`id_product`, `id_category`, `sku_code`, `name`, `base_amount`, `bonus_amount`, `cost_price`, `price`, `image_url`, `is_active`, `sort_order`, `created_at`, `updated_at`) VALUES
(1, 1, 'ML5', '5 Diamonds', 5, 0, 1350.00, 1500.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/9eb60bc8bf2b004e4db7d1cc0d5f1d8c.png', 1, 1, '2026-11-20 15:32:29', '2026-11-23 19:32:03'),
(2, 1, 'ML12', '12 Diamonds', 11, 1, 3250.00, 3500.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/9eb60bc8bf2b004e4db7d1cc0d5f1d8c.png', 1, 2, '2026-11-20 15:32:29', '2026-11-23 19:32:03'),
(3, 1, 'ML28', '28 Diamonds', 25, 3, 7500.00, 8000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/9eb60bc8bf2b004e4db7d1cc0d5f1d8c.png', 1, 3, '2026-11-20 15:32:29', '2026-11-23 19:32:03'),
(4, 1, 'ML86', '86 Diamonds', 78, 8, 20500.00, 22000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/3942e002a3f9fd2e902df5a250c8d085.png', 1, 4, '2026-11-20 15:32:29', '2026-11-23 19:34:02'),
(5, 1, 'ML172', '172 Diamonds', 156, 16, 41000.00, 44000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/3942e002a3f9fd2e902df5a250c8d085.png', 1, 5, '2026-11-20 15:32:29', '2026-11-23 19:34:02'),
(6, 1, 'ML257', '257 Diamonds', 234, 23, 61500.00, 66000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/be8666dc05b62e20fb99e36832e6c1e3.png', 1, 6, '2026-11-20 15:32:29', '2026-11-23 19:41:02'),
(7, 1, 'ML344', '344 Diamonds', 312, 32, 82000.00, 88000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/be8666dc05b62e20fb99e36832e6c1e3.png', 1, 7, '2026-11-20 15:32:29', '2026-11-23 19:41:02'),
(8, 1, 'ML429', '429 Diamonds', 390, 39, 102500.00, 110000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/07446bc3288a69f2461bee642f89589e.png', 1, 8, '2026-11-20 15:32:29', '2026-11-23 19:42:33'),
(9, 1, 'ML706', '706 Diamonds', 625, 81, 164000.00, 176000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/07446bc3288a69f2461bee642f89589e.png', 1, 9, '2026-11-20 15:32:29', '2026-11-23 19:42:33'),
(10, 1, 'ML2195', '2195 Diamonds', 1860, 335, 492000.00, 528000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/d798b13560578965e6b5835f8794c275.png', 1, 10, '2026-11-20 15:32:29', '2026-11-23 19:43:24'),
(11, 1, 'ML3688', '3688 Diamonds', 3099, 589, 820000.00, 880000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/d798b13560578965e6b5835f8794c275.png', 1, 11, '2026-11-20 15:32:29', '2026-11-23 19:43:24'),
(12, 1, 'ML5532', '5532 Diamonds', 4649, 883, 1230000.00, 1320000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/892483e757195e2086d156af24c1d8c0.png', 1, 12, '2026-11-20 15:32:29', '2026-11-23 19:44:16'),
(13, 1, 'ML9288', '9288 Diamonds', 7740, 1548, 2050000.00, 2200000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/892483e757195e2086d156af24c1d8c0.png', 1, 13, '2026-11-20 15:32:29', '2026-11-23 19:44:16'),
(14, 2, 'MLWDP', 'Weekly Diamond Pass', 0, 0, 26500.00, 28000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/4cd26117c3d28e42190ff1597896b537.png', 1, 1, '2026-11-20 15:32:29', '2026-11-23 19:47:58'),
(15, 2, 'MLTWP', 'Twilight Pass', 0, 0, 142000.00, 150000.00, 'https://cdn1.codashop.com/images/9177_12f2776b-cf1f-4d7f-ab0f-e5cf7cf3791e_14b0a2bb9d1e5be656f98de303c85844_image/458cdb5c2c23903d8e9cd9da022d5855.png', 1, 1, '2026-11-20 15:32:29', '2026-11-27 23:48:21'),
(16, 3, 'FF5', '5 Diamonds', 5, 0, 850.00, 1000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 1, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(17, 3, 'FF12', '12 Diamonds', 12, 0, 1800.00, 2000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 2, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(18, 3, 'FF50', '50 Diamonds', 50, 0, 7000.00, 7500.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 3, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(19, 3, 'FF70', '70 Diamonds', 70, 0, 9400.00, 10000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 4, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(20, 3, 'FF140', '140 Diamonds', 140, 0, 18800.00, 20000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 5, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(21, 3, 'FF355', '355 Diamonds', 355, 0, 47000.00, 50000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 6, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(22, 3, 'FF720', '720 Diamonds', 720, 0, 94000.00, 100000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 7, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(23, 3, 'FF1450', '1450 Diamonds', 1450, 0, 188000.00, 200000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 8, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(24, 3, 'FF2180', '2180 Diamonds', 2180, 0, 282000.00, 300000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 9, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(25, 3, 'FF3640', '3640 Diamonds', 3640, 0, 470000.00, 500000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 10, '2026-11-20 15:32:29', '2026-11-23 19:50:08'),
(26, 3, 'FF7290', '7290 Diamonds', 7290, 0, 940000.00, 1000000.00, 'https://cdn1.codashop.com/images/337_448ecd16-c203-497d-af3b-eecc4fbad855_product/1759843970649_04013157-7557-4929-baa7-312b6ea9d463.png', 1, 11, '2026-11-20 15:32:29', '2026-11-23 20:13:57'),
(27, 4, 'FFMM', 'Membership Mingguan', 0, 0, 28000.00, 30000.00, 'https://imgop.itemku.com/?url=https%3A%2F%2Fd1x91p7vw3vuq8.cloudfront.net%2Fitem-type%2F2025327%2F7b2rw7owcfcuej82slth4m.svg&w=48&q=75', 1, 1, '2026-11-20 15:32:29', '2026-11-23 20:18:43'),
(28, 4, 'FFMB', 'Membership Bulanan', 0, 0, 84000.00, 90000.00, 'https://imgop.itemku.com/?url=https%3A%2F%2Fd1x91p7vw3vuq8.cloudfront.net%2Fitem-type%2F2025327%2F908dvyro6t7g6fidmob83m.svg&w=48&q=75', 1, 2, '2026-11-20 15:32:29', '2026-11-23 20:19:10');

CREATE TABLE IF NOT EXISTS `product_categories` (
  `id_category` int(11) NOT NULL,
  `id_game` int(11) NOT NULL,
  `name` varchar(50) NOT NULL,
  `sort_order` int(11) NOT NULL DEFAULT 0
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

INSERT INTO `product_categories` (`id_category`, `id_game`, `name`, `sort_order`) VALUES
(1, 1, 'Diamonds', 1),
(2, 1, 'Special items', 2),
(3, 2, 'Diamonds', 1),
(4, 2, 'Membership', 2);

CREATE TABLE IF NOT EXISTS `promos` (
  `id_promo` int(11) NOT NULL,
  `id_game` int(11) DEFAULT NULL,
  `code` varchar(30) NOT NULL,
  `banner_url` varchar(500) DEFAULT NULL,
  `description` varchar(255) DEFAULT NULL,
  `discount_type` enum('percent','fixed') NOT NULL,
  `discount_value` decimal(12,2) NOT NULL,
  `max_discount` decimal(12,2) DEFAULT NULL,
  `min_purchase` decimal(12,2) NOT NULL DEFAULT 0.00,
  `quota` int(11) DEFAULT NULL,
  `used_count` int(11) NOT NULL DEFAULT 0,
  `start_at` datetime NOT NULL,
  `end_at` datetime NOT NULL,
  `is_active` tinyint(1) NOT NULL DEFAULT 1
);

INSERT INTO `promos` (`id_promo`, `id_game`, `code`, `banner_url`, `description`, `discount_type`, `discount_value`, `max_discount`, `min_purchase`, `quota`, `used_count`, `start_at`, `end_at`, `is_active`) VALUES
(1, NULL, 'HEMAT10', 'https://res.cloudinary.com/h2lxhoji/image/upload/f_auto,q_auto/WhatsApp_Image_2026-12-13_at_03.23.02', 'Diskon 10% semua game, maks. Rp10.000', 'percent', 10.00, 10000.00, 50000.00, 1000, 0, '2026-11-01 00:00:00', '2026-12-31 23:59:59', 1),
(2, 1, 'MLBB5K', 'https://res.cloudinary.com/h2lxhoji/image/upload/f_auto,q_auto/WhatsApp_Image_2026-12-13_at_03.23.01', 'Potongan Rp5.000 khusus Mobile Legends', 'fixed', 5000.00, NULL, 80000.00, 500, 0, '2026-11-01 00:00:00', '2026-12-31 23:59:59', 1);

CREATE TABLE IF NOT EXISTS `transactions` (
  `id_transaction` bigint(20) NOT NULL,
  `nomor_invoice` varchar(30) NOT NULL,
  `id_user` int(11) DEFAULT NULL,
  `id_product` int(11) NOT NULL,
  `id_payment_method` int(11) NOT NULL,
  `id_promo` int(11) DEFAULT NULL,
  `game_user_id` varchar(30) NOT NULL,
  `game_zone_id` varchar(10) DEFAULT NULL,
  `game_nickname` varchar(50) DEFAULT NULL,
  `customer_email` varchar(80) DEFAULT NULL,
  `customer_phone` varchar(20) DEFAULT NULL,
  `product_name` varchar(100) NOT NULL,
  `quantity` int(11) NOT NULL DEFAULT 1,
  `unit_price` decimal(12,2) NOT NULL,
  `discount_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `fee_amount` decimal(12,2) NOT NULL DEFAULT 0.00,
  `total_amount` decimal(12,2) NOT NULL,
  `status` enum('pending','paid','processing','success','failed','expired','refunded') NOT NULL DEFAULT 'pending',
  `created_at` datetime NOT NULL DEFAULT current_timestamp(),
  `updated_at` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ;

CREATE TABLE IF NOT EXISTS `users` (
  `id_user` int(11) NOT NULL,
  `email` varchar(80) NOT NULL,
  `username` varchar(20) NOT NULL,
  `password_hash` varchar(255) NOT NULL,
  `no_hp` varchar(20) DEFAULT NULL,
  `role` enum('customer','admin') NOT NULL DEFAULT 'customer',
  `tgl_buat` datetime NOT NULL DEFAULT current_timestamp(),
  `tgl_update` datetime NOT NULL DEFAULT current_timestamp() ON UPDATE current_timestamp()
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_general_ci;

CREATE TABLE IF NOT EXISTS refresh_tokens (
    id_token INT AUTO_INCREMENT PRIMARY KEY,
    id_user INT NOT NULL,
    token VARCHAR(512) NOT NULL,
    expires_at DATETIME NOT NULL
);

ALTER TABLE `games`
  ADD PRIMARY KEY (`id_game`),
  ADD UNIQUE KEY `uk_games_slug` (`slug`);

ALTER TABLE `payments`
  ADD PRIMARY KEY (`id_payment`),
  ADD UNIQUE KEY `uk_payments_transaction` (`id_transaction`),
  ADD UNIQUE KEY `uk_payments_gateway_ref` (`gateway_reference`);

ALTER TABLE `payment_methods`
  ADD PRIMARY KEY (`id_payment_method`),
  ADD UNIQUE KEY `uk_payment_methods_code` (`code`);

ALTER TABLE `products`
  ADD PRIMARY KEY (`id_product`),
  ADD UNIQUE KEY `uk_products_sku` (`sku_code`),
  ADD KEY `idx_products_category` (`id_category`);

ALTER TABLE `product_categories`
  ADD PRIMARY KEY (`id_category`),
  ADD UNIQUE KEY `uk_category_game_name` (`id_game`,`name`);

ALTER TABLE `promos`
  ADD PRIMARY KEY (`id_promo`),
  ADD UNIQUE KEY `uk_promos_code` (`code`),
  ADD KEY `fk_promo_game` (`id_game`);

ALTER TABLE `transactions`
  ADD PRIMARY KEY (`id_transaction`),
  ADD UNIQUE KEY `uk_transactions_invoice` (`nomor_invoice`),
  ADD KEY `idx_transactions_user` (`id_user`),
  ADD KEY `idx_transactions_status` (`status`),
  ADD KEY `idx_transactions_game_user` (`game_user_id`,`game_zone_id`),
  ADD KEY `idx_transactions_created` (`created_at`),
  ADD KEY `fk_trx_product` (`id_product`),
  ADD KEY `fk_trx_payment_method` (`id_payment_method`),
  ADD KEY `fk_trx_promo` (`id_promo`);

ALTER TABLE `users`
  ADD PRIMARY KEY (`id_user`),
  ADD UNIQUE KEY `uk_users_email` (`email`),
  ADD UNIQUE KEY `uk_users_username` (`username`);

ALTER TABLE `refresh_tokens`
  ADD KEY `idx_refresh_tokens_user` (`id_user`),
  ADD KEY `idx_refresh_tokens_token` (`token`(191));

ALTER TABLE `games`
  MODIFY `id_game` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=4;

ALTER TABLE `payments`
  MODIFY `id_payment` bigint(20) NOT NULL AUTO_INCREMENT;

ALTER TABLE `payment_methods`
  MODIFY `id_payment_method` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=12;

ALTER TABLE `products`
  MODIFY `id_product` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `product_categories`
  MODIFY `id_category` int(11) NOT NULL AUTO_INCREMENT, AUTO_INCREMENT=6;

ALTER TABLE `promos`
  MODIFY `id_promo` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `transactions`
  MODIFY `id_transaction` bigint(20) NOT NULL AUTO_INCREMENT;

ALTER TABLE `users`
  MODIFY `id_user` int(11) NOT NULL AUTO_INCREMENT;

ALTER TABLE `payments`
  ADD CONSTRAINT `fk_payment_trx` FOREIGN KEY (`id_transaction`) REFERENCES `transactions` (`id_transaction`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `products`
  ADD CONSTRAINT `fk_product_category` FOREIGN KEY (`id_category`) REFERENCES `product_categories` (`id_category`) ON UPDATE CASCADE;

ALTER TABLE `product_categories`
  ADD CONSTRAINT `fk_category_game` FOREIGN KEY (`id_game`) REFERENCES `games` (`id_game`) ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE `promos`
  ADD CONSTRAINT `fk_promo_game` FOREIGN KEY (`id_game`) REFERENCES `games` (`id_game`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `transactions`
  ADD CONSTRAINT `fk_trx_payment_method` FOREIGN KEY (`id_payment_method`) REFERENCES `payment_methods` (`id_payment_method`) ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_trx_product` FOREIGN KEY (`id_product`) REFERENCES `products` (`id_product`) ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_trx_promo` FOREIGN KEY (`id_promo`) REFERENCES `promos` (`id_promo`) ON DELETE SET NULL ON UPDATE CASCADE,
  ADD CONSTRAINT `fk_trx_user` FOREIGN KEY (`id_user`) REFERENCES `users` (`id_user`) ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE `refresh_tokens`
  ADD CONSTRAINT `fk_refresh_tokens_user` FOREIGN KEY (`id_user`) REFERENCES `users` (`id_user`) ON DELETE CASCADE ON UPDATE CASCADE;
COMMIT;
