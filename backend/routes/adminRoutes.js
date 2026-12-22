const express = require("express");
const router = express.Router();
const { requireAdmin } = require("../middleware/authMiddleware");
const Booking = require("../models/Booking");
const HoursConfig = require("../models/HoursConfig");
const DayRule = require("../models/DayRule");
const engine = require("../lib/bookingEngine");
const { Service, Technician, serviceInput, techInput } = require("../lib/catalog");
const { randomUUID } = require("node:crypto");

// ── Auth check ────────────────────────────────────────────────────────────────

router.get("/me", requireAdmin, (req, res) => {
  res.json({ ok: true, role: "admin" });
});

// ── Bookings ──────────────────────────────────────────────────────────────────

// GET /api/admin/bookings?from=YYYY-MM-DD
router.get("/bookings", requireAdmin, async (req, res) => {
  try {
    const { from } = req.query;
    const query = {};
    if (from) query.date = { $gte: from };

    const bookings = await Booking.find(query).sort({ date: 1, time: 1 });

    const normalized = bookings.map((b) => ({
      _id: b._id,
      name: b.customerName || b.name || b.fullName || "",
      phone: b.phone || "",
      email: b.email || "",
      notes: b.notes || "",
      serviceName: b.serviceName || "",
      serviceCategory: b.serviceCategory || b.category || "",
      bookingType: b.bookingType || "regular",
      date: b.date,
      time: b.time,
      endTime: b.endTime || "",
      status: b.status || "confirmed",
      source: b.source || "website",
      price: b.price ?? null,
      technicianId: b.technicianId || "alla",
      technicianName: b.technicianName || "Alla",
      durationMinutes: b.durationMinutes || null,
      createdAt: b.createdAt,
    }));

    res.json(normalized);
  } catch (error) {
    console.error("admin/bookings GET error:", error.message);
    res.status(500).json({ message: "Failed to fetch bookings" });
  }
});

// Phone bookings and rescheduling use exactly the same resource checks as website bookings.
function sendError(res,e){if(!e.status)console.error("Admin request:", e.message);return res.status(e.status||500).json({message:e.status?e.message:"Request failed"});}
router.post("/bookings", requireAdmin, async (req,res)=>{try{res.status(201).json(await engine.create(req.body,"phone"));}catch(e){sendError(res,e);}});
router.put("/bookings/:id", requireAdmin, async (req,res)=>{try{res.json(await engine.update(req.params.id,req.body));}catch(e){sendError(res,e);}});
router.delete("/bookings/:id", requireAdmin, async (req,res)=>{try{const deleted=await engine.serialized(()=>Booking.findByIdAndDelete(req.params.id));if(!deleted)return res.status(404).json({message:"Booking not found"});res.json({message:"Deleted successfully"});}catch(e){sendError(res,e);}});
router.get("/availability", requireAdmin, async(req,res)=>{try{const {availableSlots}=await engine.options({date:req.query.date,serviceId:req.query.serviceId,technicianId:req.query.technicianId});res.json({slots:availableSlots,availableSlots,closed:!availableSlots.length});}catch(e){sendError(res,e);}});

router.get("/catalog",requireAdmin,async(req,res)=>{try{res.json({services:await Service.find().lean(),technicians:await Technician.find().lean()});}catch(e){sendError(res,e);}});
for(const [route,Model,validate] of [["services",Service,serviceInput],["technicians",Technician,techInput]]){
 router.post("/"+route,requireAdmin,async(req,res)=>{try{res.status(201).json(await engine.serialized(()=>Model.create({_id:randomUUID(),...validate(req.body)})));}catch(e){sendError(res,e);}});
 router.put("/"+route+"/:id",requireAdmin,async(req,res)=>{try{
  const updated=await engine.serialized(async()=>{
   const old=await Model.findById(req.params.id).lean();if(!old)throw engine.error(404,"Not found");
   const next=validate({...old,...req.body});if(route==="technicians"&&old._id==="alla"&&!next.active)throw engine.error(400,"Alla is the default technician");
   return Model.findByIdAndUpdate(old._id,{$set:next},{new:true,runValidators:true});
  });res.json(updated);
 }catch(e){sendError(res,e);}});
 router.delete("/"+route+"/:id",requireAdmin,async(req,res)=>{try{
  if(route==="technicians"&&req.params.id==="alla")throw engine.error(400,"Alla is the default technician");
  const updated=await engine.serialized(()=>Model.findByIdAndUpdate(req.params.id,{$set:{active:false}},{new:true}));
  if(!updated)throw engine.error(404,"Not found");res.json(updated);
 }catch(e){sendError(res,e);}});
}

// ── Hours ─────────────────────────────────────────────────────────────────────

// GET /api/admin/hours
router.get("/hours", requireAdmin, async (req, res) => {
  try {
    let config = await HoursConfig.findOne();
    if (!config) {
      // Create default on first access
      config = await HoursConfig.create({});
    }
    res.json(config);
  } catch (error) {
    console.error("admin/hours GET error:", error.message);
    res.status(500).json({ message: "Failed to fetch hours" });
  }
});

// PUT /api/admin/hours — saves to DB, affects booking form immediately
router.put("/hours", requireAdmin, async (req, res) => {
  try {
    let config = await HoursConfig.findOne();
    if (!config) {
      config = new HoursConfig(req.body);
    } else {
      config.regular = req.body.regular;
      config.nails = req.body.nails;
    }
    await config.save();
    res.json(config);
  } catch (error) {
    console.error("admin/hours PUT error:", error.message);
    res.status(500).json({ message: "Failed to save hours" });
  }
});

// ── Rules (closed days, hour overrides, time blocks) ─────────────────────────

// GET /api/admin/rules?from=YYYY-MM-DD
router.get("/rules", requireAdmin, async (req, res) => {
  try {
    const { from } = req.query;
    const query = from ? { date: { $gte: from } } : {};
    const rules = await DayRule.find(query).sort({ date: 1 });
    res.json(rules);
  } catch (error) {
    console.error("admin/rules GET error:", error.message);
    res.status(500).json({ message: "Failed to fetch rules" });
  }
});

// POST /api/admin/rules — saves closed day / hour override / block to DB
router.post("/rules", requireAdmin, async (req, res) => {
  try {
    const { date, kind, open, close, blocks } = req.body;
    if (!date || !kind) {
      return res.status(400).json({ message: "date and kind are required" });
    }

    // If a rule of the same kind already exists for this date, replace it
    await DayRule.deleteOne({ date, kind });

    const rule = await DayRule.create({
      date,
      kind,
      open: open || null,
      close: close || null,
      blocks: blocks || [],
    });

    res.status(201).json(rule);
  } catch (error) {
    console.error("admin/rules POST error:", error.message);
    res.status(500).json({ message: "Failed to save rule" });
  }
});

// DELETE /api/admin/rules/:id
router.delete("/rules/:id", requireAdmin, async (req, res) => {
  try {
    const deleted = await DayRule.findByIdAndDelete(req.params.id);
    if (!deleted) return res.status(404).json({ message: "Rule not found" });
    res.json({ message: "Deleted" });
  } catch (error) {
    console.error("admin/rules DELETE error:", error.message);
    res.status(500).json({ message: "Failed to delete rule" });
  }
});

module.exports = router;
