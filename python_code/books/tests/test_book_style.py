"""The two kinds of book people can choose between."""

from django.contrib.auth import get_user_model
from rest_framework.test import APITestCase

from books.models import Book

User = get_user_model()


class BookStyleTests(APITestCase):
    def setUp(self):
        self.ravi = User.objects.create_user(username="ravi", password="a-long-pass-1")
        self.sai = User.objects.create_user(username="sai", password="a-long-pass-2")
        self.client.force_authenticate(self.ravi)

    def test_a_person_chooses_the_style_and_can_change_it_later(self):
        made = self.client.post("/api/books/", {"title": "Shop", "style": "account", "color": "red"})
        self.assertEqual(made.status_code, 201)
        self.assertEqual((made.data["style"], made.data["color"]), ("account", "red"))

        address = f"/api/books/{made.data['id']}/"
        self.assertEqual(self.client.patch(address, {"style": "leather", "color": "green"}).status_code, 200)
        booklet = self.client.get(f"{address}booklet/").data
        self.assertEqual((booklet["style"], booklet["color"]), ("leather", "green"))

    def test_changing_one_book_leaves_the_others_alone(self):
        stock = Book.objects.create(owner=self.ravi, title="Stock", style="leather")
        sales = Book.objects.create(owner=self.ravi, title="Sales", style="leather")
        self.client.patch(f"/api/books/{sales.pk}/", {"style": "account"})
        stock.refresh_from_db()
        self.assertEqual(stock.style, "leather")

    def test_a_book_made_without_a_style_is_a_leather_ledger(self):
        self.assertEqual(self.client.post("/api/books/", {"title": "Old way"}).data["style"], "leather")

    def test_an_unknown_style_is_refused(self):
        self.assertEqual(self.client.post("/api/books/", {"title": "Bad", "style": "glass"}).status_code, 400)

    def test_a_reader_sees_the_style_but_cannot_change_it(self):
        book = Book.objects.create(owner=self.ravi, title="Shared", style="account")
        self.client.post(f"/api/books/{book.pk}/shares/", {"username": "sai"})
        self.client.force_authenticate(self.sai)
        self.assertEqual(self.client.get(f"/api/books/{book.pk}/booklet/").data["style"], "account")
        self.assertIn(self.client.patch(f"/api/books/{book.pk}/", {"style": "leather"}).status_code, (403, 404))
        book.refresh_from_db()
        self.assertEqual(book.style, "account")
