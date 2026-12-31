import express from "express";
import authenticate from "../modules/config/authenticate";
import { listRoster, rosterAction, rosterHistory, rotations } from "../services/roster/roster.service";
import { decideRequest, listRequests, requestOptions, submitRequest } from "../services/roster/rosterRequest.service";
import { exportRosterReport, rosterReport } from "../services/roster/rosterReport.service";

const roster = express.Router();

roster.use(authenticate);
roster.get("/", listRoster);
roster.get("/history", rosterHistory);
roster.get("/report", rosterReport);
roster.get("/report/export", exportRosterReport);
roster.get("/request-options", requestOptions);
roster.get("/requests", listRequests);
roster.post("/requests", submitRequest);
roster.post("/requests/:requestId/:action", decideRequest);
roster.get("/rotations", rotations);
roster.post("/rotations", rotations);
roster.post("/rotations/:rotationId/archive", rotations);
roster.post("/draft", rosterAction("draft"));
roster.post("/validate", rosterAction("validate"));
roster.post("/publish", rosterAction("publish"));
roster.post("/discard", rosterAction("discard"));

export default roster;
