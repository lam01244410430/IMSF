"""In-memory S3 client double for receipt object-storage tests."""

import io

from botocore.exceptions import ClientError


class FakeS3Client:
    def __init__(self):
        self.objects = {}

    @staticmethod
    def _not_found(operation):
        raise ClientError({"Error": {"Code": "404"}}, operation)

    def put_object(self, *, Bucket, Key, Body, ContentType):
        self.objects[(Bucket, Key)] = (bytes(Body), ContentType)

    def delete_object(self, *, Bucket, Key):
        self.objects.pop((Bucket, Key), None)
        return {}

    def head_object(self, *, Bucket, Key):
        if (Bucket, Key) not in self.objects:
            self._not_found("HeadObject")
        return {}

    def get_object(self, *, Bucket, Key):
        try:
            content, _content_type = self.objects[(Bucket, Key)]
        except KeyError:
            self._not_found("GetObject")
        return {"Body": io.BytesIO(content)}
