const Booking=require("../models/Booking");
const engine=require("../lib/bookingEngine");
const {sendBookingConfirmationEmail,sendBookingUpdatedEmail,sendBookingCancelledEmail,sendAdminBookingAlert}=require("../services/emailService");
function respond(res,e){if(!e.status)console.error("Booking error:",e.message);return res.status(e.status||500).json({message:e.status?e.message:"Booking request failed"});}
function notify(fn,b){Promise.resolve().then(()=>fn(b)).catch(e=>console.error("Booking email failed:",e.message));}
exports.getAvailability=async(req,res)=>{try{const {availableSlots}=await engine.options({date:req.query.date,serviceId:req.query.serviceId,technicianId:req.query.technicianId});res.json({availableSlots});}catch(e){respond(res,e);}};
exports.createBooking=async(req,res)=>{try{const booking=await engine.create(req.body,"website");res.status(201).json({message:"Booking created successfully",booking});notify(sendBookingConfirmationEmail,booking);notify(sendAdminBookingAlert,booking);}catch(e){respond(res,e);}};
exports.getAllBookings=async(req,res)=>{try{res.json(await Booking.find().sort({createdAt:-1}).lean());}catch(e){respond(res,e);}};
exports.updateBooking=async(req,res)=>{try{const booking=await engine.update(req.params.id,req.body);res.json({message:"Booking updated successfully",booking});notify(booking.status==="cancelled"?sendBookingCancelledEmail:sendBookingUpdatedEmail,booking);}catch(e){respond(res,e);}};
exports.deleteBooking=async(req,res)=>{try{const deleted=await engine.serialized(()=>Booking.findByIdAndDelete(req.params.id));if(!deleted)return res.status(404).json({message:"Booking not found"});res.json({message:"Booking deleted successfully"});}catch(e){respond(res,e);}};
