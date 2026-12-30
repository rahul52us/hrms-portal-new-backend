import express from "express";
import authenticate from "../modules/config/authenticate";
import { listRoster, rosterAction, rosterHistory } from "../services/roster/roster.service";

const roster = express.Router();

roster.use(authenticate);
roster.get("/", listRoster);
roster.get("/history", rosterHistory);
roster.post("/draft", rosterAction("draft"));
roster.post("/validate", rosterAction("validate"));
roster.post("/publish", rosterAction("publish"));
roster.post("/discard", rosterAction("discard"));

export default roster;
