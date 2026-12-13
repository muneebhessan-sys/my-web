package pk.ams.works

import org.junit.Assert.assertEquals
import org.junit.Test

class BillingTest {
    @Test fun rupeesConvertToPaisaWithHalfUp() {
        assertEquals(123456L, rupeesToPaisa("1234.56"))
        assertEquals(101L, rupeesToPaisa("1.005"))
    }

    @Test fun lineAndBillTotalsDoNotDoublePaisa() {
        val item = BillItem("Box", "2", 12500L)
        assertEquals(25000L, lineSubtotalPaisa(item))
        val bill = Bill("AMS-1", "Test", "", listOf(item), 1000L, 500L, 20000L, 0L)
        assertEquals(24500L, billTotal(bill))
    }

    @Test fun whatsappMessageKeepsCompanyAndAddress() {
        val bill = Bill("AMS-1", "Ali", "03086555653", listOf(BillItem("Item", "1", 10000L)), 0L, 0L, 5000L, 0L)
        val message = billMessage(bill, false)
        assertEquals(true, message.contains("ASHFAQ MUGHAL & SONS"))
        assertEquals(true, message.contains("Gujranwala, Pakistan"))
        assertEquals(true, message.contains("Remaining: PKR 50.00"))
    }
}
