/**
 * Logs the XML files that sit directly in the Drive root.
 *
 * Read only: it checks that the script can reach Drive before any
 * function moves or splits files.
 */
function listRootXmlFiles() {
  const root_folder = DriveApp.getRootFolder();
  const files = root_folder.getFiles();
  let xml_count = 0;

  while (files.hasNext()) {
    const file = files.next();
    if (!file.getName().toLowerCase().endsWith('.xml')) {
      continue;
    }
    xml_count += 1;
    // Logger.log formats numbers with %s as floats ("9.0"), so the
    // message is built as a template string instead.
    Logger.log(
      `${file.getName()} | ${file.getSize()} bytes | ${file.getId()}`
    );
  }

  Logger.log(`XML files in the Drive root: ${xml_count}`);
}
