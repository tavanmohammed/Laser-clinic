const express = require("express");
const router = express.Router();
const { requireAdmin } = require("../middleware/authMiddleware");
const bookingController = require("../controllers/BookingController");

router.get("/availability", bookingController.getAvailability);
router.get("/", requireAdmin, bookingController.getAllBookings);
router.post("/", bookingController.createBooking);
router.put("/:id", requireAdmin, bookingController.updateBooking);
router.delete("/:id", requireAdmin, bookingController.deleteBooking);

module.exports = router;
