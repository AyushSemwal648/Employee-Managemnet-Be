import type { Request, Response } from "express";
import Attendance from "../models/attendance.ts";
import Employee from "../models/employee.ts";
import Leave from "../models/leave.ts";
import { Types } from "mongoose";

// ✅ Helper to ensure every handler returns Promise<void>
const send = (res: Response, status: number, body: any): void => {
  res.status(status).json(body);
};

// Employee Check-In
const checkIn = async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId } = req.body;

    const employee = await Employee.findOne({ userId });
    if (!employee) {
      send(res, 404, { success: false, error: "Employee not found" });
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const existingAttendance = await Attendance.findOne({
      employeeId: employee._id,
      date: today
    });

    if (existingAttendance?.checkIn) {
      send(res, 400, {
        success: false,
        error: "Already checked in today",
        checkInTime: existingAttendance.checkIn
      });
      return;
    }

    const checkInTime = new Date();

    const attendance = await Attendance.findOneAndUpdate(
      { employeeId: employee._id, date: today },
      { checkIn: checkInTime, status: "present" },
      { upsert: true, new: true }
    );

    send(res, 200, {
      success: true,
      message: "Checked in successfully",
      checkInTime,
      status: "present",
      data: { attendanceId: attendance._id }
    });
  } catch (error) {
    send(res, 500, {
      success: false,
      error: "Check-in failed",
      details: error instanceof Error ? error.message : error
    });
  }
};

// Employee Check-Out
const checkOut = async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId } = req.body;

    const employee = await Employee.findOne({ userId });
    if (!employee) {
      send(res, 404, { success: false, error: "Employee not found" });
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const attendance = await Attendance.findOne({
      employeeId: employee._id,
      date: today
    });

    if (!attendance?.checkIn) {
      send(res, 400, {
        success: false,
        error: "No check-in found for today. Please check in first."
      });
      return;
    }

    if (attendance.checkOut) {
      send(res, 400, {
        success: false,
        error: "Already checked out today",
        checkOutTime: attendance.checkOut
      });
      return;
    }

    const checkOutTime = new Date();

    const workingHours =
      (checkOutTime.getTime() - attendance.checkIn.getTime()) /
      (1000 * 60 * 60);

    const status = workingHours < 6 ? "half-day" : "present";

    attendance.checkOut = checkOutTime;
    attendance.workingHours = Number(workingHours.toFixed(2));
    attendance.status = status;
    await attendance.save();

    send(res, 200, {
      success: true,
      message: "Checked out successfully",
      workingHours: attendance.workingHours,
      status
    });
  } catch (error) {
    send(res, 500, {
      success: false,
      error: "Check-out failed",
      details: error instanceof Error ? error.message : error
    });
  }
};

// Get today's attendance
const getTodayAttendance = async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId } = req.params;

    const employee = await Employee.findOne({ userId });
    if (!employee) {
      send(res, 404, { success: false, error: "Employee not found" });
      return;
    }

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const attendance = await Attendance.findOne({
      employeeId: employee._id,
      date: today
    });

    if (!attendance) {
      send(res, 200, {
        success: true,
        data: { hasCheckedIn: false, status: "absent" }
      });
      return;
    }

    let workingHours = attendance.workingHours || 0;
    if (attendance.checkIn && !attendance.checkOut) {
      const now = new Date();
      workingHours = Number(
        ((now.getTime() - attendance.checkIn.getTime()) / (1000 * 60 * 60)).toFixed(2)
      );
    }

    send(res, 200, {
      success: true,
      data: {
        hasCheckedIn: Boolean(attendance.checkIn),
        hasCheckedOut: Boolean(attendance.checkOut),
        workingHours,
        status: attendance.status
      }
    });
  } catch (error) {
    send(res, 500, { success: false, error: "Error fetching attendance" });
  }
};

// Attendance history
const getEmployeeAttendance = async (req: Request, res: Response): Promise<void> => {
  try {
    const { userId } = req.params;
    const { month, year, page = 1, limit = 31 } = req.query;

    const employee = await Employee.findOne({ userId });
    if (!employee) {
      send(res, 404, { success: false, error: "Employee not found" });
      return;
    }

    const currentDate = new Date();
    const m = month ? +month - 1 : currentDate.getMonth();
    const y = year ? +year : currentDate.getFullYear();

    const start = new Date(y, m, 1);
    const end = new Date(y, m + 1, 0);
    end.setHours(23, 59, 59, 999);

    const p = +page;
    const l = +limit;

    const attendance = await Attendance.find({
      employeeId: employee._id,
      date: { $gte: start, $lte: end }
    })
      .sort({ date: -1 })
      .skip((p - 1) * l)
      .limit(l);

    const totalCount = await Attendance.countDocuments({
      employeeId: employee._id,
      date: { $gte: start, $lte: end }
    });

    send(res, 200, {
      success: true,
      attendance,
      pagination: {
        currentPage: p,
        totalPages: Math.ceil(totalCount / l),
        totalCount
      }
    });
  } catch (error) {
    send(res, 500, { success: false, error: "Error fetching attendance history" });
  }
};

// Admin manual mark
const markAttendance = async (req: Request, res: Response): Promise<void> => {
  try {
    const { employeeId, date, status } = req.body;

    if (!employeeId || !date || !status) {
      send(res, 400, { success: false, error: "Missing fields" });
      return;
    }

    const employee = await Employee.findById(employeeId);
    if (!employee) {
      send(res, 404, { success: false, error: "Employee not found" });
      return;
    }

    const day = new Date(date);
    day.setHours(0, 0, 0, 0);

    const attendance = await Attendance.findOneAndUpdate(
      { employeeId: employee._id, date: day },
      { status },
      { upsert: true, new: true }
    );

    send(res, 200, { success: true, data: attendance });
  } catch (error) {
    send(res, 500, { success: false, error: "Error marking attendance" });
  }
};

// Admin stats
const getAllEmployeesAttendance = async (req: Request, res: Response): Promise<void> => {
  try {
    send(res, 200, { success: true, message: "Stub OK ✅" });
  } catch {
    send(res, 500, { success: false, error: "Error" });
  }
};

const getAttendanceStatistics = async (req: Request, res: Response): Promise<void> => {
  try {
    send(res, 200, { success: true, message: "Stub OK ✅" });
  } catch {
    send(res, 500, { success: false, error: "Error" });
  }
};

export {
  checkIn,
  checkOut,
  getTodayAttendance,
  getEmployeeAttendance,
  markAttendance,
  getAllEmployeesAttendance,
  getAttendanceStatistics
};
