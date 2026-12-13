package pk.ams.works

import android.content.Context
import android.content.Intent
import android.net.Uri
import android.os.Bundle
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.BorderStroke
import androidx.compose.foundation.Image
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.lazy.LazyColumn
import androidx.compose.foundation.lazy.items
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.verticalScroll
import androidx.compose.material.icons.Icons
import androidx.compose.material.icons.automirrored.filled.ArrowBack
import androidx.compose.material.icons.filled.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.res.painterResource
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.core.content.ContextCompat
import org.json.JSONArray
import org.json.JSONObject
import java.text.SimpleDateFormat
import java.util.*

private val Navy = Color(0xFF10243B)
private val Gold = Color(0xFFC8A15A)
private val Ivory = Color(0xFFFAF8F3)
private val Midnight = Color(0xFF071426)

data class BillItem(val name: String, val qty: String, val ratePaisa: Long)
data class Bill(val id: String, val client: String, val phone: String, val items: List<BillItem>, val discountPaisa: Long, val deliveryPaisa: Long, val paidPaisa: Long, val timestamp: Long)

class MainActivity : ComponentActivity() {
    private var restoreData: ((String) -> Unit)? = null

    private val backupPicker = registerForActivityResult(ActivityResultContracts.CreateDocument("application/json")) { uri ->
        if (uri != null) {
            contentResolver.openOutputStream(uri)?.use { output ->
                output.write(buildBackupJson().toByteArray(Charsets.UTF_8))
            }
        }
    }

    private val restorePicker = registerForActivityResult(ActivityResultContracts.OpenDocument()) { uri ->
        if (uri != null) {
            contentResolver.openInputStream(uri)?.bufferedReader()?.use { reader -> restoreData?.invoke(reader.readText()) }
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent { AmsApp(this) }
    }

    fun shareWhatsApp(message: String, phone: String = "") {
        val target = phone.filter { it.isDigit() }.let { if (it.startsWith("0")) "92" + it.drop(1) else it }
        val uri = if (target.isNotBlank()) Uri.parse("https://wa.me/$target?text=${Uri.encode(message)}") else Uri.parse("https://wa.me/?text=${Uri.encode(message)}")
        val intent = Intent(Intent.ACTION_VIEW, uri)
        try { startActivity(intent) } catch (_: Exception) {
            startActivity(Intent.createChooser(Intent(Intent.ACTION_SEND).apply { type = "text/plain"; putExtra(Intent.EXTRA_TEXT, message) }, "Send bill"))
        }
    }

    fun saveJson(key: String, json: String) = getSharedPreferences("ams", Context.MODE_PRIVATE).edit().putString(key, json).apply()
    fun readJson(key: String): String = getSharedPreferences("ams", Context.MODE_PRIVATE).getString(key, "[]") ?: "[]"
    fun exportBackup() = backupPicker.launch("AMS-Backup-${SimpleDateFormat("yyyyMMdd-HHmm", Locale.ENGLISH).format(Date())}.json")
    fun importBackup(onRestored: (String) -> Unit) { restoreData = onRestored; restorePicker.launch(arrayOf("application/json")) }
    fun buildBackupJson(): String = JSONObject().put("app", "AMS Works").put("company", "ASHFAQ MUGHAL & SONS").put("phone", "03086555653").put("address", "Gujranwala, Pakistan").put("bills", JSONArray(readJson("bills"))).put("catalog", JSONArray(readJson("catalog"))).toString(2)
}

@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AmsApp(activity: MainActivity) {
    var tab by remember { mutableIntStateOf(0) }
    var urdu by remember { mutableStateOf(false) }
    var dark by remember { mutableStateOf(false) }
    var bills by remember { mutableStateOf(loadBills(activity.readJson("bills"))) }
    var items by remember { mutableStateOf(loadCatalog(activity.readJson("catalog"))) }

    val colors = if (dark) darkColorScheme(primary = Gold, background = Midnight, surface = Color(0xFF0B1C32), onBackground = Color(0xFFEAF0F7)) else lightColorScheme(primary = Navy, secondary = Gold, background = Ivory, surface = Color(0xFFFDFCF9), onBackground = Navy)

    MaterialTheme(colorScheme = colors) {
        Scaffold(
            topBar = {
                TopAppBar(
                    title = { Row(verticalAlignment = Alignment.CenterVertically) {
                        Image(painterResource(R.drawable.company_logo), null, Modifier.size(46.dp))
                        Spacer(Modifier.width(8.dp)); Column { Text(if (urdu) "اشفاق مغل اینڈ سنز" else "ASHFAQ MUGHAL & SONS", fontWeight = FontWeight.Bold, fontSize = 14.sp); Text("Gujranwala, Pakistan", fontSize = 11.sp, color = Gold) }
                    } },
                    actions = {
                        TextButton(onClick = { dark = !dark }) { Text(if (dark) "Light" else "Dark") }
                        TextButton(onClick = { urdu = !urdu }) { Text(if (urdu) "EN" else "اردو") }
                    }
                )
            },
            bottomBar = {
                NavigationBar(containerColor = colors.surface.copy(alpha = 0.92f)) {
                    val labels = if (urdu) listOf("ہوم","خاتہ","بل","اسٹاک","مزید") else listOf("Home","Khata","Bills","Stock","More")
                    val icons = listOf(Icons.Default.Home, Icons.Default.People, Icons.Default.Receipt, Icons.Default.Inventory, Icons.Default.MoreHoriz)
                    labels.forEachIndexed { i, label -> NavigationBarItem(selected = tab == i, onClick = { tab = i }, icon = { Icon(icons[i], null) }, label = { Text(label) }) }
                }
            }
        ) { padding ->
            Box(Modifier.padding(padding)) {
                when (tab) {
                    0 -> HomeScreen(bills) { tab = 2 }
                    1 -> KhataScreen(bills) { tab = 2 }
                    2 -> BillBuilderScreen(activity, urdu, items, bills, onSaved = { bill, catalog -> bills = listOf(bill) + bills; items = catalog; activity.saveJson("bills", billsToJson(bills)); activity.saveJson("catalog", catalogToJson(catalog)) })
                    3 -> StockScreen(items) { catalog -> items = catalog; activity.saveJson("catalog", catalogToJson(catalog)) }
                                4 -> MoreScreen(activity, urdu) { imported ->
                        try {
                            val root = JSONObject(imported)
                            activity.saveJson("bills", root.optJSONArray("bills")?.toString() ?: "[]")
                            activity.saveJson("catalog", root.optJSONArray("catalog")?.toString() ?: "[]")
                            bills = loadBills(activity.readJson("bills"))
                            items = loadCatalog(activity.readJson("catalog"))
                        } catch (_: Exception) { }
                    }
                }
            }
        }
    }
}

@Composable fun HomeScreen(bills: List<Bill>, onNewBill: () -> Unit) {
    val receivable = bills.sumOf { bill -> bill.items.sumOf { it.qty.toDoubleOrNull()?.let { q -> (q * it.ratePaisa).toLong() } ?: 0L } - bill.discountPaisa + bill.deliveryPaisa - bill.paidPaisa }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        GlassCard { Column(Modifier.padding(16.dp)) { Text("Clients & Khata", fontWeight = FontWeight.Bold, fontSize = 18.sp); Spacer(Modifier.height(12.dp)); Text("Total Lena", color = Color(0xFF238A55)); Text(pkr(receivable), fontSize = 28.sp, fontWeight = FontWeight.Bold); Spacer(Modifier.height(12.dp)); Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) { Button(onClick = onNewBill, Modifier.weight(1f)) { Text("+ Make Bill") }; OutlinedButton(onClick = {}, Modifier.weight(1f)) { Text("Add Client") } } } }
        GlassCard { Column(Modifier.padding(16.dp)) { Text("Recent Bills", fontWeight = FontWeight.Bold); if (bills.isEmpty()) Text("No saved bills yet", color = Color.Gray) else bills.take(5).forEach { Text("${it.id}  •  ${it.client.ifBlank { "Walk-in" }}  •  ${pkr(billTotal(it))}") } } }
    }
}

@Composable fun KhataScreen(bills: List<Bill>, onNewBill: () -> Unit) {
    val parties = bills.groupBy { it.client.ifBlank { "Walk-in" } }.mapValues { entry -> entry.value.sumOf { billTotal(it) - it.paidPaisa } }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.End) { Button(onClick = onNewBill) { Text("+ Add Bill") } }
        if (parties.isEmpty()) Text("No clients or Khata entries yet", Modifier.padding(16.dp), color = Color.Gray)
        parties.forEach { (name, balance) -> GlassCard { Row(Modifier.fillMaxWidth().padding(14.dp), verticalAlignment = Alignment.CenterVertically) { Column(Modifier.weight(1f)) { Text(name, fontWeight = FontWeight.Bold); Text(if (balance >= 0) "Lena: ${pkr(balance)}" else "Dena: ${pkr(-balance)}", color = if (balance >= 0) Color(0xFF238A55) else Color(0xFFB73A3A)) }; OutlinedButton(onClick = onNewBill) { Text("Bill") } } } }
    }
}

@Composable fun BillBuilderScreen(activity: MainActivity, urdu: Boolean, catalog: List<CatalogItem>, bills: List<Bill>, onSaved: (Bill, List<CatalogItem>) -> Unit) {
    var client by remember { mutableStateOf("") }; var phone by remember { mutableStateOf("") }
    var itemName by remember { mutableStateOf("") }; var qty by remember { mutableStateOf("1") }; var rate by remember { mutableStateOf("") }
    var discount by remember { mutableStateOf("0") }; var delivery by remember { mutableStateOf("0") }; var paid by remember { mutableStateOf("0") }
    var lines by remember { mutableStateOf(listOf<BillItem>()) }

    val previewLines = if (itemName.isNotBlank() && lines.none { it.name == itemName }) lines + BillItem(itemName, qty.ifBlank { "1" }, rupeesToPaisa(rate)) else lines
    val previewDiscount = rupeesToPaisa(discount); val previewDelivery = rupeesToPaisa(delivery); val previewPaid = rupeesToPaisa(paid)
    val previewSubtotal = previewLines.sumOf { lineSubtotalPaisa(it) }; val previewTotal = previewSubtotal - previewDiscount + previewDelivery; val remaining = (previewTotal - previewPaid).coerceAtLeast(0)

    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        GlassCard { Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text(if (urdu) "نیا بل" else "Quick Bill", fontWeight = FontWeight.Bold, fontSize = 20.sp)
            OutlinedTextField(client, { client = it }, label = { Text("Client name") }, Modifier.fillMaxWidth())
            OutlinedTextField(phone, { phone = it }, label = { Text("WhatsApp / Phone") }, Modifier.fillMaxWidth())
            OutlinedTextField(itemName, { itemName = it }, label = { Text("Item name") }, Modifier.fillMaxWidth())
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) { OutlinedTextField(qty, { qty = it }, label = { Text("Qty") }, Modifier.weight(1f)); OutlinedTextField(rate, { rate = it }, label = { Text("Rate PKR") }, Modifier.weight(1f), keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal)) }
            if (catalog.isNotEmpty()) Row(Modifier.horizontalScroll(rememberScrollState()), horizontalArrangement = Arrangement.spacedBy(6.dp)) { catalog.take(8).forEach { item -> AssistChip(onClick = { itemName = item.name; rate = paisaToRupees(item.ratePaisa) }, label = { Text(item.name) }) } }
            Button(onClick = { if (itemName.isNotBlank()) { lines = lines + BillItem(itemName, qty.ifBlank { "1" }, rupeesToPaisa(rate)); itemName = ""; qty = "1"; rate = "" } }, Modifier.fillMaxWidth()) { Text("+ Add Item") }
            Row(Modifier.fillMaxWidth(), horizontalArrangement = Arrangement.spacedBy(8.dp)) { OutlinedTextField(discount, { discount = it }, label = { Text("Discount") }, Modifier.weight(1f)); OutlinedTextField(delivery, { delivery = it }, label = { Text("Delivery") }, Modifier.weight(1f)); OutlinedTextField(paid, { paid = it }, label = { Text("Paid now") }, Modifier.weight(1f)) }
        } }

        GlassCard(borderGold = true) { Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Row(Modifier.fillMaxWidth(), verticalAlignment = Alignment.CenterVertically) { Image(painterResource(R.drawable.company_logo), null, Modifier.size(64.dp)); Spacer(Modifier.width(10.dp)); Column(Modifier.weight(1f)) { Text(if (urdu) "اشفاق مغل اینڈ سنز" else "ASHFAQ MUGHAL & SONS", fontWeight = FontWeight.Bold); Text("MANUFACTURING & TRADING", fontSize = 11.sp); Text("Gujranwala, Pakistan • 03086555653", fontSize = 10.sp) } }
            HorizontalDivider(color = Gold)
            Text("Client: ${client.ifBlank { "Walk-in" }}", fontWeight = FontWeight.SemiBold); Text(prettyNow())
            previewLines.forEach { Text("${it.name}  ${it.qty} × ${pkr(it.ratePaisa)}  = ${pkr(lineSubtotalPaisa(it))}", fontSize = 13.sp) }
            HorizontalDivider(); Text("Subtotal: ${pkr(previewSubtotal)}"); Text("Discount: ${pkr(previewDiscount)}"); Text("Delivery: ${pkr(previewDelivery)}"); Text("Grand Total: ${pkr(previewTotal)}", fontWeight = FontWeight.Bold, fontSize = 18.sp); Text("Paid: ${pkr(previewPaid)}"); Text("Remaining: ${pkr(remaining)}", color = if (remaining > 0) Color(0xFFB73A3A) else Color(0xFF238A55), fontWeight = FontWeight.Bold)
        } }

        Button(onClick = {
            if (previewLines.isNotEmpty()) {
                val bill = Bill("AMS-${System.currentTimeMillis().toString().takeLast(8)}", client, phone, previewLines, previewDiscount, previewDelivery, previewPaid, System.currentTimeMillis())
                val catalogMap = (catalog + previewLines.map { CatalogItem(it.name, it.ratePaisa) }).associateBy { it.name }.values.toList()
                onSaved(bill, catalogMap)
                val message = billMessage(bill, urdu)
                activity.shareWhatsApp(message, phone)
            }
        }, enabled = previewLines.isNotEmpty(), Modifier.fillMaxWidth().height(52.dp)) { Icon(Icons.Default.Send, null); Spacer(Modifier.width(8.dp)); Text("Save & Send on WhatsApp") }
    }
}

@Composable fun StockScreen(items: List<CatalogItem>, onChanged: (List<CatalogItem>) -> Unit) {
    var name by remember { mutableStateOf("") }; var rate by remember { mutableStateOf("") }
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
        Text("Inventory & Items", fontWeight = FontWeight.Bold, fontSize = 20.sp)
        GlassCard { Column(Modifier.padding(14.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) { OutlinedTextField(name, { name = it }, label = { Text("Item name") }, Modifier.fillMaxWidth()); OutlinedTextField(rate, { rate = it }, label = { Text("Selling rate PKR") }, Modifier.fillMaxWidth()); Button(onClick = { if (name.isNotBlank()) onChanged(items + CatalogItem(name, rupeesToPaisa(rate))); name = ""; rate = "" }, Modifier.align(Alignment.End)) { Text("Save Item") } } }
        items.forEach { GlassCard { Row(Modifier.fillMaxWidth().padding(14.dp)) { Text(it.name, Modifier.weight(1f), fontWeight = FontWeight.Bold); Text(pkr(it.ratePaisa)) } } }
    }
}

@Composable fun MoreScreen(activity: MainActivity, urdu: Boolean, onRestored: (String) -> Unit) {
    Column(Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
        Text(if (urdu) "مزید" else "More", fontWeight = FontWeight.Bold, fontSize = 20.sp)
        GlassCard { Column(Modifier.padding(8.dp)) {
            TextButton(onClick = { activity.exportBackup() }, Modifier.fillMaxWidth()) { Text("Export Local Backup") }
            TextButton(onClick = { activity.importBackup(onRestored) }, Modifier.fillMaxWidth()) { Text("Restore JSON Backup") }
        } }
        listOf("Orders", "Production", "Purchases", "Payments", "Dispatch", "Reports", "BOM Recipes", "Stock History", "Activity Log", "Alerts", "Company Profile", "PIN Security", "About").forEach { label -> GlassCard { TextButton(onClick = {}, Modifier.fillMaxWidth()) { Text(label, Modifier.fillMaxWidth()) } } }
    }
}

@Composable fun GlassCard(modifier: Modifier = Modifier, borderGold: Boolean = false, content: @Composable ColumnScope.() -> Unit) {
    Card(modifier.fillMaxWidth(), shape = RoundedCornerShape(16.dp), colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface.copy(alpha = 0.88f)), border = BorderStroke(if (borderGold) 1.dp else 0.6.dp, if (borderGold) Gold else Color.White.copy(alpha = 0.55f)), elevation = CardDefaults.cardElevation(2.dp)) { Column(content = content) }
}

data class CatalogItem(val name: String, val ratePaisa: Long)

fun rupeesToPaisa(text: String): Long = try { val value = text.toBigDecimal().movePointRight(2).setScale(0, java.math.RoundingMode.HALF_UP).toLong(); value.coerceAtLeast(0) } catch (_: Exception) { 0L }
fun paisaToRupees(paisa: Long): String = (paisa / 100).toString() + "." + (paisa % 100).toString().padStart(2, '0')
fun pkr(paisa: Long): String = "PKR %,d".format(Locale.US, paisa / 100) + "." + (paisa % 100).toString().padStart(2, '0')
fun lineSubtotalPaisa(item: BillItem): Long = try { ((item.qty.toBigDecimal() * item.ratePaisa.toBigDecimal()).setScale(0, java.math.RoundingMode.HALF_UP).toLong()) } catch (_: Exception) { 0L }
fun billTotal(bill: Bill): Long = bill.items.sumOf { lineSubtotalPaisa(it) } - bill.discountPaisa + bill.deliveryPaisa
fun prettyNow(): String = SimpleDateFormat("dd MMM yyyy, hh:mm:ss a", Locale.ENGLISH).format(Date())
fun billMessage(bill: Bill, urdu: Boolean): String {
    val head = if (urdu) "ASHFAQ MUGHAL & SONS - بل" else "ASHFAQ MUGHAL & SONS"
    val lines = bill.items.joinToString("\n") { "• ${it.name} - ${it.qty} x ${pkr(it.ratePaisa)}" }
    val total = billTotal(bill); val remaining = (total - bill.paidPaisa).coerceAtLeast(0)
    return "$head\nBill # ${bill.id}\n${prettyNow()}\nGujranwala, Pakistan\nPhone: 03086555653\n${if (bill.client.isBlank()) "" else "Client: ${bill.client}"}\n$lines\nDiscount: ${pkr(bill.discountPaisa)}\nDelivery: ${pkr(bill.deliveryPaisa)}\nBill Total: ${pkr(total)}\nReceived: ${pkr(bill.paidPaisa)}\nRemaining: ${pkr(remaining)}"
}

fun loadCatalog(text: String): List<CatalogItem> = try { val arr = JSONArray(text); (0 until arr.length()).map { val o = arr.getJSONObject(it); CatalogItem(o.optString("name"), o.optLong("ratePaisa")) } } catch (_: Exception) { emptyList() }
fun catalogToJson(list: List<CatalogItem>): String = JSONArray().apply { list.forEach { put(JSONObject().put("name", it.name).put("ratePaisa", it.ratePaisa)) } }.toString()
fun loadBills(text: String): List<Bill> = try { val arr = JSONArray(text); (0 until arr.length()).map { val o = arr.getJSONObject(it); val ia = o.optJSONArray("items") ?: JSONArray(); val items = (0 until ia.length()).map { val x = ia.getJSONObject(it); BillItem(x.optString("name"), x.optString("qty"), x.optLong("ratePaisa")) }; Bill(o.optString("id"), o.optString("client"), o.optString("phone"), items, o.optLong("discountPaisa"), o.optLong("deliveryPaisa"), o.optLong("paidPaisa"), o.optLong("timestamp")) } } catch (_: Exception) { emptyList() }.sortedByDescending { it.timestamp }
fun billsToJson(list: List<Bill>): String = JSONArray().apply { list.forEach { b -> val items = JSONArray().apply { b.items.forEach { put(JSONObject().put("name", it.name).put("qty", it.qty).put("ratePaisa", it.ratePaisa)) } }; put(JSONObject().put("id", b.id).put("client", b.client).put("phone", b.phone).put("discountPaisa", b.discountPaisa).put("deliveryPaisa", b.deliveryPaisa).put("paidPaisa", b.paidPaisa).put("timestamp", b.timestamp).put("items", items)) } }.toString()
