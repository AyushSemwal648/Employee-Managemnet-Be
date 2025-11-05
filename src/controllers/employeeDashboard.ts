import type { Request, Response } from "express";
import Employee from "../models/employee.ts";
import Leave from "../models/leave.ts";

const getEmployeeDashboard = async (req: Request, res: Response): Promise<void> => {
  try {
    console.log('=== Dashboard API Called ===');
    console.log('User from middleware:', req.user ? `${req.user.email} (${req.user.role})` : 'Not found');

    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const endOfToday = new Date(today);
    endOfToday.setHours(23, 59, 59, 999);

    const totalEmployees = await Employee.countDocuments();

    const employeesOnLeave = await Leave.find({
      status: 'approved',
      fromDate: { $lte: endOfToday },
      endDate: { $gte: today }
    })
      .populate({
        path: 'employeeId',
        populate: [
          { path: 'userId', select: 'name email image role' },
          { path: 'department', select: 'name' }
        ]
      })
      .lean();

    const employeesOnLeaveFormatted: any[] = [];
    const employeeIdsOnLeave: string[] = [];

    for (const leave of employeesOnLeave) {
      if (
        leave.employeeId &&
        typeof leave.employeeId === 'object' &&
        '_id' in leave.employeeId &&
        'userId' in leave.employeeId
      ) {
        const employee = leave.employeeId as any;
        const employeeIdStr = employee._id.toString();

        if (!employeeIdsOnLeave.includes(employeeIdStr)) {
          employeeIdsOnLeave.push(employeeIdStr);

          employeesOnLeaveFormatted.push({
            _id: employee._id,
            employeeId: employee.employeeId || 'N/A',
            name: employee.userId?.name || 'Unknown',
            email: employee.userId?.email || '',
            image: employee.userId?.image || '',
            department: employee.department?.name || 'Unassigned',
            phoneNumber: employee.phoneNumber || '',
            leaveDetails: {
              leaveType: leave.leaveType,
              fromDate: leave.fromDate,
              endDate: leave.endDate,
              totalDays: leave.totalDays,
              isHalfDay: leave.isHalfDay || false,
              reason: leave.reason || 'N/A',
              appliedDate: leave.appliedDate || leave.createdAt
            }
          });
        }
      }
    }

    const leaveBreakdown = {
      casual: employeesOnLeave.filter(l => l.leaveType === 'casual').length,
      sick: employeesOnLeave.filter(l => l.leaveType === 'sick').length
    };

    const dashboardData = {
      summary: {
        totalEmployees,
        employeesOnLeaveToday: employeeIdsOnLeave.length,
        employeesWorkingToday: totalEmployees - employeeIdsOnLeave.length,
        leaveBreakdown
      },
      employeesOnLeave: employeesOnLeaveFormatted,
      date: today.toISOString().split('T')[0]
    };

    res.status(200).json({ success: true, data: dashboardData });

  } catch (error: any) {
    console.error(error);
    res.status(500).json({
      success: false,
      error: "Error fetching employee dashboard data",
      details: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
  }
};

const getWorkingEmployeesToday = async (req: Request, res: Response): Promise<void> => {
  try {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    const endOfToday = new Date(today);
    endOfToday.setHours(23, 59, 59, 999);

    const employeesOnLeaveIds = await Leave.find({
      status: "approved",
      fromDate: { $lte: endOfToday },
      endDate: { $gte: today }
    }).distinct("employeeId");

    const workingEmployees = await Employee.find({
      _id: { $nin: employeesOnLeaveIds }
    })
      .populate("userId", { password: 0 })
      .populate("department")
      .lean();

    const formatted = workingEmployees.map((emp: any) => ({
      _id: emp._id,
      employeeId: emp.employeeId || 'N/A',
      name: emp.userId?.name || '',
      email: emp.userId?.email || '',
      image: emp.userId?.image || '',
      department: emp.department?.name || 'N/A',
      phoneNumber: emp.phoneNumber || '',
      role: emp.userId?.role || 'employee'
    }));

    res.status(200).json({
      success: true,
      data: {
        totalWorkingToday: formatted.length,
        workingEmployees: formatted
      }
    });

  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: "Error fetching working employees data",
      details: error.message
    });
  }
};

const getLeaveReport = async (req: Request, res: Response): Promise<void> => {
  try {
    const { startDate, endDate } = req.query;

    const start = new Date(startDate as string);
    const end = new Date(endDate as string);

    start.setHours(0, 0, 0, 0);
    end.setHours(23, 59, 59, 999);

    const leaves = await Leave.find({
      status: "approved",
      $or: [
        { fromDate: { $gte: start, $lte: end } },
        { endDate: { $gte: start, $lte: end } },
        { fromDate: { $lt: start }, endDate: { $gt: end } }
      ]
    })
      .populate({
        path: 'employeeId',
        populate: [
          { path: 'userId', select: 'name email image' },
          { path: 'department', select: 'name' }
        ]
      })
      .lean();

    const totalEmployees = await Employee.countDocuments();

    const uniqueEmployeesOnLeave = [
      ...new Set(leaves.map(l => (l.employeeId as any)?._id?.toString()))
    ].filter(Boolean);

    const formatted = leaves.map((leave: any) => ({
      leaveId: leave._id,
      employeeName: leave.employeeId?.userId?.name,
      employeeCode: leave.employeeId?.employeeId,
      department: leave.employeeId?.department?.name,
      leaveType: leave.leaveType,
      fromDate: leave.fromDate,
      endDate: leave.endDate,
      totalDays: leave.totalDays,
      isHalfDay: leave.isHalfDay,
      reason: leave.reason
    }));

    res.status(200).json({
      success: true,
      data: {
        dateRange: {
          startDate: start.toISOString().split("T")[0],
          endDate: end.toISOString().split("T")[0]
        },
        summary: {
          totalEmployees,
          employeesOnLeave: uniqueEmployeesOnLeave.length,
          employeesWorking: totalEmployees - uniqueEmployeesOnLeave.length,
          totalLeaveRequests: leaves.length
        },
        leaveDetails: formatted
      }
    });

  } catch (error: any) {
    res.status(500).json({
      success: false,
      error: "Error fetching leave report",
      details: error.message
    });
  }
};

export { getEmployeeDashboard, getWorkingEmployeesToday, getLeaveReport };
