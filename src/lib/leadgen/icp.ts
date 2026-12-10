import type { IcpConfig } from "./types";

/**
 * Ideal customer profile, taken from the Build Spec (sections 4-6) and the Outreach
 * Sequences campaign map (section 2), 9 Dec 2026. Editable in the app.
 */
export const DEFAULT_ICP: IcpConfig = {
  countries: ["Canada", "United States"],
  exclude_titles: ["student", "intern", "recruiter", "talent acquisition", "human resources", "retired", "professor", "lecturer", "seeking opportunities", "open to work"],
  exclude_keywords: ["bim outsourcing", "cad outsourcing", "outsourcing services", "offshore bim", "offshore engineering", "staffing agency", "recruitment agency", "training institute"],
  min_employees: 10,
  hot: 70,
  warm: 50,
  rules: `Required: the company is located in Canada or the United States.
Disqualify: offshore BIM or energy outsourcing competitors (they sell what we sell), staffing agencies, schools and training providers, software vendors.
+25 hiring in the last 90 days for energy modeler, building performance analyst, BIM modeler or coordinator, Revit technician, VDC coordinator or mechanical designer.
+20 (A, B) projects mention NECB, BC Step Code, ASHRAE 90.1, LEED or energy modeling.
+10 (A, B, C) healthcare, school, multifamily or long-term care projects.
+25 (B) geothermal or ground-source heat pumps mentioned.
+15 (C, D) uses Revit or offers BIM services.
+30 (D) offers laser scanning or reality capture.
+30 (E) general, mechanical or electrical contractor with a VDC or BIM team.
+30 (F) building product manufacturer with BIM or specification content pages.
+30 (CFD) data centre, cold storage, pharma or critical facilities.
-20 fewer than about 10 staff.
An in-house energy or BIM team is not a minus: the offer is overflow capacity.`,
  profiles: [
    {
      code: "A", name: "Energy modeling support", enabled: true,
      company_types: ["mechanical engineering consultant", "MEP consulting engineers", "building sustainability consultant", "building performance consulting"],
      titles: ["Energy Modeler", "Building Performance Analyst", "Sustainability Lead", "Director of Sustainability", "Mechanical Principal"],
      keywords: ["energy modeling", "energy modelling", "NECB", "Step Code", "ASHRAE 90.1", "LEED", "IES-VE", "building performance"],
      post_keywords: ["energy modeling consultant", "BC Step Code", "NECB energy model", "ASHRAE 90.1 Appendix G", "hiring energy modeler"],
      web_queries: ["\"hiring\" \"energy modeler\" consulting engineers", "energy modeling NECB project mechanical consultant blog", "Toronto Green Standard energy model consultant"],
    },
    {
      code: "B", name: "Loads & geothermal", enabled: true,
      company_types: ["mechanical engineering consultant", "HVAC design engineers", "geothermal design engineering"],
      titles: ["Mechanical Principal", "HVAC Design Lead", "Senior Mechanical Engineer", "Geothermal Designer"],
      keywords: ["geothermal", "ground source heat pump", "load calculation", "HVAC design", "district energy", "heat balance"],
      post_keywords: ["geothermal design building", "ground source heat pump project", "HVAC load modeling", "district geothermal"],
      web_queries: ["geothermal feasibility study mechanical engineers project", "ground source heat pump design firm announcement", "geothermal retrofit tender award engineering"],
    },
    {
      code: "C", name: "BIM production support", enabled: true,
      company_types: ["architecture firm", "architectural and engineering design", "MEP design firm"],
      titles: ["BIM Manager", "Design Manager", "Production Manager", "Digital Practice Lead", "BIM Coordinator"],
      keywords: ["Revit", "BIM", "clash detection", "coordination", "drawing production", "ISO 19650"],
      post_keywords: ["hiring BIM coordinator", "hiring Revit technician", "Revit production deadline", "BIM manager hiring"],
      web_queries: ["\"hiring\" \"BIM coordinator\" architecture firm", "architecture firm Revit BIM team project announcement", "design contract award architects healthcare school"],
    },
    {
      code: "D", name: "Scan to BIM", enabled: true,
      company_types: ["3D laser scanning company", "reality capture services", "land surveying 3D scanning"],
      titles: ["Founder", "Owner", "Operations Manager", "Production Manager", "Director of Reality Capture"],
      keywords: ["laser scanning", "reality capture", "point cloud", "scan to BIM", "as-built", "LiDAR"],
      post_keywords: ["scan to BIM", "point cloud to Revit", "laser scanning project", "reality capture services"],
      web_queries: ["3D laser scanning company as-built services", "scan to BIM project blog reality capture firm"],
    },
    {
      code: "E", name: "BIM for contractors", enabled: true,
      company_types: ["general contractor", "mechanical contractor", "electrical contractor"],
      titles: ["VDC Manager", "BIM Manager", "Preconstruction Manager", "Director of Virtual Design and Construction"],
      keywords: ["VDC", "virtual design and construction", "preconstruction", "clash detection", "shop drawings", "prefabrication"],
      post_keywords: ["VDC coordinator hiring", "virtual design and construction project", "BIM coordination contractor"],
      web_queries: ["\"hiring\" \"VDC coordinator\" contractor", "general contractor virtual design construction team project"],
    },
    {
      code: "F", name: "Revit families", enabled: true,
      company_types: ["building product manufacturer", "HVAC equipment manufacturer", "architectural product manufacturer"],
      titles: ["Technical Services Manager", "Product Marketing Manager", "Product Manager", "Specification Manager"],
      keywords: ["Revit families", "BIM objects", "specification", "BIM content", "CAD downloads", "architects and engineers"],
      post_keywords: ["new Revit families available", "BIM objects for our products", "download our BIM content"],
      web_queries: ["building product manufacturer BIM content download page", "manufacturer launches Revit families"],
    },
    {
      code: "CFD", name: "CFD (1-to-1, written by hand)", enabled: false,
      company_types: ["data center design", "cold storage developer", "pharmaceutical facility engineering"],
      titles: ["Critical Facilities Lead", "Mechanical Principal", "Director of Data Center Engineering"],
      keywords: ["data center cooling", "computational fluid dynamics", "cold storage", "cleanroom", "critical facilities"],
      post_keywords: ["data center cooling design", "CFD airflow analysis data hall"],
      web_queries: ["data center project engineering announcement Canada", "cold storage facility design award"],
    },
  ],
};
